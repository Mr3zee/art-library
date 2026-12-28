package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.catalog.core.CatalogException.Kind
import io.github.mr3zee.artlibrary.catalog.cover.CoverService
import io.github.mr3zee.artlibrary.catalog.source.SourceException
import io.github.mr3zee.artlibrary.catalog.source.SourceHttp
import io.github.mr3zee.artlibrary.catalog.storage.EditionRepository
import io.github.mr3zee.artlibrary.catalog.storage.StoredEdition
import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.cleanName
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.domain.ManualEdition
import io.github.mr3zee.artlibrary.domain.describe
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateGoogleBooksKey
import io.github.mr3zee.artlibrary.domain.validateManualEdition
import io.github.mr3zee.artlibrary.domain.validateOpenLibraryKey
import io.github.mr3zee.artlibrary.domain.validateSearchLimit
import io.github.mr3zee.artlibrary.domain.validateSearchQuery
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.withTimeoutOrNull
import java.util.UUID
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes
import kotlin.time.TimeSource

/** The editions of the catalog. `catalog.proto` has the rules of each function. */
internal class EditionService(
    private val editions: EditionRepository,
    private val covers: CoverService,
    private val http: SourceHttp,
    private val sources: SourceQueries,
    scope: CoroutineScope,
    private val sourceTimeLimit: Duration,
    private val timeSource: TimeSource = TimeSource.Monotonic,
) {
    private val flights = SingleFlight<Any, Edition>(scope)

    suspend fun lookupByIsbn(text: String): Edition {
        val isbn = when (val result = Isbn13.parse(text)) {
            is IsbnParseResult.Valid -> result.isbn
            is IsbnParseResult.Invalid -> invalid(result.error.describe(text))
        }
        return flights.run(isbn) {
            val budget = SourceBudget(sourceTimeLimit, timeSource)
            val stored = editions.findByIsbn(isbn.value)
                ?: editions.store(sources.findByIsbn(isbn, budget).withinLimits())
            withCover(stored, budget)
        }
    }

    suspend fun search(query: String, limit: Int): List<Candidate> {
        val words = searchWords(validateSearchQuery(query).orInvalid())
        validateSearchLimit(limit).orInvalid()
        if (words.isEmpty()) return emptyList()

        return sources.search(words, limit, SourceBudget(sourceTimeLimit, timeSource))
    }

    suspend fun import(source: EditionSource?, key: String): Edition {
        when (source) {
            EditionSource.OPEN_LIBRARY -> validateOpenLibraryKey(key).orInvalid()
            EditionSource.GOOGLE_BOOKS -> validateGoogleBooksKey(key).orInvalid()
            EditionSource.MANUAL, null -> invalid("This source has no import.")
        }
        return flights.run(source to key) {
            val budget = SourceBudget(sourceTimeLimit, timeSource)
            val stored = editions.findByKey(source, key)
                ?: editions.store(sources.findByKey(source, key, budget).withinLimits(), requestedKey = key)
            withCover(stored, budget)
        }
    }

    /** Downloads a missing cover. A failure isn't an error: the next call tries it again. */
    private suspend fun withCover(stored: StoredEdition, budget: SourceBudget): Edition {
        val url = stored.missingCoverUrl ?: return stored.edition
        val content = when (val answer = budget.ask("The cover $url") { http.downloadCover(url) }) {
            is Answer.Value -> answer.value
            Answer.Unavailable -> return stored.edition
        }
        val cover = covers.storeDownload(url, content, budget.left) ?: return stored.edition
        editions.setCover(stored.edition.id, cover.key)
        return stored.edition.copy(cover = cover)
    }

    /** Downloads the cover for [CoverQueue]. Does nothing when the image isn't valid. It waits for a busy converter. */
    suspend fun downloadCover(editionId: String, url: String) {
        val content = withTimeoutOrNull(BACKGROUND_DOWNLOAD_TIME) { http.downloadCover(url) }
            ?: throw SourceException("No answer in $BACKGROUND_DOWNLOAD_TIME")
        val cover = covers.storeDownload(url, content, BACKGROUND_CONVERSION_TIME, inBackground = true) ?: return
        editions.setCover(editionId, cover.key)
    }

    suspend fun createManual(accountId: String, values: ManualEdition, coverKey: String?): Edition {
        checkAccount(accountId)
        val data = validateManualEdition(values.cleaned()).orInvalid().toData()
        return editions.createManual(accountId, data, findCover(coverKey))
    }

    suspend fun updateManual(id: String, accountId: String, values: ManualEdition, coverKey: String?): Edition {
        val data = validateManualEdition(values.cleaned()).orInvalid().toData()
        val uuid = parseUuid(id)
        val creator = uuid?.let { editions.findCreator(it) } ?: notFound("This edition doesn't exist.")
        if (creator.accountId != accountId) {
            throw CatalogException(Kind.FORBIDDEN, "Only the account that created the edition can change it.", Refusal(RefusalReason.OTHER_CREATOR))
        }
        return editions.updateManual(uuid, accountId, data, findCover(coverKey))
    }

    /** A friend sees the texts, and a copy of a friend's book has texts of that friend (T-101). */
    private fun ManualEdition.cleaned() = copy(
        title = cleanName(title), subtitle = subtitle?.let(::cleanName), authors = authors.map(::cleanName), publisher = publisher?.let(::cleanName),
    )

    private suspend fun findCover(key: String?): Cover? = optionalText(key)?.let {
        covers.find(it) ?: noCover()
    }

    /** Returns the editions in the order of [ids], and the IDs without an edition. */
    suspend fun get(ids: List<String>): Pair<List<Edition>, List<String>> {
        if (ids.size > MAX_IDS) invalid("A request has at most $MAX_IDS editions.")
        val uuids = ids.distinct().associateWith(::parseUuid)
        val found = editions.findAll(uuids.values.filterNotNull().distinct()).associateBy { it.id }
        val results = uuids.map { (id, uuid) -> id to found[uuid?.toString()] }
        return results.mapNotNull { it.second }.distinctBy { it.id } to
            results.filter { it.second == null }.map { it.first }
    }

    private companion object {
        const val MAX_IDS = 500
        val BACKGROUND_DOWNLOAD_TIME = 1.minutes
        val BACKGROUND_CONVERSION_TIME = 1.minutes
    }
}

internal fun checkAccount(id: String) {
    if (id.isBlank() || '\u0000' in id) invalid("The account is missing.")
}

private val UUID_FORMAT = Regex("[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")

// UUID.fromString also accepts short groups, for example `1-1-1-1-1`.
internal fun parseUuid(text: String): UUID? = if (UUID_FORMAT.matches(text)) UUID.fromString(text) else null

/**
 * Removes the operators of the query languages of the sources, for example `title:` and `-word`.
 * The user types words, not a query.
 */
internal fun searchWords(query: String): String = query
    .replace(Regex("""[+\-&|!(){}\[\]^"~*?:\\/]"""), " ")
    .split(' ')
    .filter { it.isNotEmpty() }
    .joinToString(" ") { if (it in setOf("AND", "OR", "NOT")) it.lowercase() else it }

private fun ManualEdition.toData() = EditionData(
    title = title,
    subtitle = subtitle,
    authors = authors,
    publisher = publisher,
    publishDate = publishDate,
    pageCount = pageCount,
    language = language,
    heightMm = heightMm,
    widthMm = widthMm,
    thicknessMm = thicknessMm,
    isbn13 = isbn13,
)
