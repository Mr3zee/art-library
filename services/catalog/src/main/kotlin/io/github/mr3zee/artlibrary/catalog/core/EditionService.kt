package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.catalog.core.CatalogException.Kind
import io.github.mr3zee.artlibrary.catalog.cover.CoverService
import io.github.mr3zee.artlibrary.catalog.source.BookSource
import io.github.mr3zee.artlibrary.catalog.source.SourceHttp
import io.github.mr3zee.artlibrary.catalog.storage.EditionRepository
import io.github.mr3zee.artlibrary.catalog.storage.StoredEdition
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.domain.ManualEdition
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateGoogleBooksKey
import io.github.mr3zee.artlibrary.domain.validateManualEdition
import io.github.mr3zee.artlibrary.domain.validateOpenLibraryKey
import io.github.mr3zee.artlibrary.domain.validateSearchLimit
import io.github.mr3zee.artlibrary.domain.validateSearchQuery
import kotlinx.coroutines.CoroutineScope
import java.util.UUID
import kotlin.time.Duration

/**
 * The editions of the catalog. `catalog.proto` has the rules of each function.
 *
 * @param sources in the order in which a lookup asks them
 */
internal class EditionService(
    private val editions: EditionRepository,
    private val covers: CoverService,
    private val http: SourceHttp,
    private val sources: List<BookSource>,
    scope: CoroutineScope,
    private val sourceTimeLimit: Duration,
) {
    private val flights = SingleFlight<Any, Edition>(scope)

    suspend fun lookupByIsbn(text: String): Edition {
        val isbn = when (val result = Isbn13.parse(text)) {
            is IsbnParseResult.Valid -> result.isbn
            is IsbnParseResult.Invalid -> invalid(result.error.message)
        }
        return flights.run(isbn) {
            val budget = SourceBudget(sourceTimeLimit)
            val stored = editions.findByIsbn(isbn.value)
                ?: editions.store(fetchByIsbn(isbn, budget).withinLimits())
            withCover(stored, budget)
        }
    }

    private suspend fun fetchByIsbn(isbn: Isbn13, budget: SourceBudget): SourceEdition {
        var allAnswered = true
        for (source in sources) {
            when (val answer = budget.ask(source.name, isLast = source == sources.last()) { source.findByIsbn(isbn) }) {
                is Answer.Value -> answer.value?.let { return it }
                Answer.Unavailable -> allAnswered = false
            }
        }
        if (allAnswered) notFound("No edition has the ISBN $isbn.")
        unavailable("A source of book data doesn't answer. Try again later.")
    }

    suspend fun search(query: String, limit: Int): List<Candidate> {
        val words = searchWords(validateSearchQuery(query).orInvalid())
        validateSearchLimit(limit).orInvalid()
        if (words.isEmpty()) return emptyList()

        val budget = SourceBudget(sourceTimeLimit)
        val found = mutableListOf<Candidate>()
        var anyAnswered = false
        for (source in sources) {
            if (found.size >= limit) break
            val answer = budget.ask(source.name, isLast = source == sources.last()) { source.search(words, limit) }
            if (answer is Answer.Value) {
                anyAnswered = true
                val known = found.mapNotNullTo(mutableSetOf()) { it.isbn13 }
                found += answer.value.filter { it.isbn13 == null || it.isbn13 !in known }
            }
        }
        if (!anyAnswered) unavailable("No source of book data answers. Try again later.")
        return found.take(limit)
    }

    suspend fun import(source: EditionSource?, key: String): Edition {
        when (source) {
            EditionSource.OPEN_LIBRARY -> validateOpenLibraryKey(key).orInvalid()
            EditionSource.GOOGLE_BOOKS -> validateGoogleBooksKey(key).orInvalid()
            EditionSource.MANUAL, null -> invalid("This source has no import.")
        }
        return flights.run(source to key) {
            val budget = SourceBudget(sourceTimeLimit)
            val stored = editions.findByKey(source, key)
                ?: editions.store(fetchByKey(source, key, budget).withinLimits(), requestedKey = key)
            withCover(stored, budget)
        }
    }

    private suspend fun fetchByKey(source: EditionSource, key: String, budget: SourceBudget): SourceEdition {
        val client = sources.find { it.source == source }
            ?: unavailable("This source isn't set up on this instance.")
        return when (val answer = budget.ask(client.name) { client.findByKey(key) }) {
            is Answer.Value -> answer.value ?: notFound("The source doesn't have this edition.")
            Answer.Unavailable -> unavailable("${client.name} doesn't answer. Try again later.")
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

    suspend fun createManual(accountId: String, values: ManualEdition, coverKey: String?): Edition {
        if (accountId.isBlank() || '\u0000' in accountId) invalid("The account of the edition is missing.")
        val data = validateManualEdition(values).orInvalid().toData()
        return editions.createManual(accountId, data, findCover(coverKey))
    }

    suspend fun updateManual(id: String, accountId: String, values: ManualEdition, coverKey: String?): Edition {
        val data = validateManualEdition(values).orInvalid().toData()
        val uuid = parseUuid(id)
        val creator = uuid?.let { editions.findCreator(it) } ?: notFound("This edition doesn't exist.")
        if (creator.accountId != accountId) {
            throw CatalogException(Kind.FORBIDDEN, "Only the account that created the edition can change it.")
        }
        return editions.updateManual(uuid, data, findCover(coverKey))
    }

    private suspend fun findCover(key: String?): Cover? = optionalText(key)?.let {
        covers.find(it) ?: throw CatalogException(Kind.CONFLICT, "The cover doesn't exist. Upload it again.")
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
    }
}

private fun unavailable(message: String): Nothing = throw CatalogException(Kind.UNAVAILABLE, message)

private val UUID_FORMAT = Regex("[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")

// UUID.fromString also accepts short groups, for example `1-1-1-1-1`.
private fun parseUuid(text: String): UUID? = if (UUID_FORMAT.matches(text)) UUID.fromString(text) else null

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
