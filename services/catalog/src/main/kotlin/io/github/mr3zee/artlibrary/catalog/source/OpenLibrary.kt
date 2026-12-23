package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.catalog.core.Answer
import io.github.mr3zee.artlibrary.catalog.core.Candidate
import io.github.mr3zee.artlibrary.catalog.core.EditionData
import io.github.mr3zee.artlibrary.catalog.core.EditionSource
import io.github.mr3zee.artlibrary.catalog.core.QueueClock
import io.github.mr3zee.artlibrary.catalog.core.SourceEdition
import io.github.mr3zee.artlibrary.catalog.core.withActiveTimeoutOrNull
import io.github.mr3zee.artlibrary.common.logText
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.validateOpenLibraryKey
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlinx.coroutines.sync.Mutex
import kotlinx.serialization.json.JsonObject
import org.slf4j.LoggerFactory
import java.io.IOException
import kotlin.time.ComparableTimeMark
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource

/** The [API of Open Library](https://openlibrary.org/developers/api). */
internal class OpenLibrary(
    private val http: SourceHttp,
    private val timeSource: TimeSource.WithComparableMarks = TimeSource.Monotonic,
) : BookSource {
    override val source = EditionSource.OPEN_LIBRARY
    override val name = "Open Library"

    /**
     * An edition needs several requests. When many editions share the rate limit, all of them get slow and run out
     * of time. So the service gets one edition at a time, in the order of the calls.
     */
    private val turn = Mutex()

    // This address redirects to the address of the edition.
    override suspend fun findByIsbn(isbn: Isbn13): SourceEdition? = findAt("/isbn/$isbn", isbn)

    override suspend fun findByKey(key: String): SourceEdition? = findAt("/books/$key", isbn = null)

    private suspend fun findAt(path: String, isbn: Isbn13?): SourceEdition? {
        QueueClock.queue { turn.lock() }
        return try {
            fetch(path, isbn)
        } finally {
            turn.unlock()
        }
    }

    private suspend fun fetch(path: String, isbn: Isbn13?): SourceEdition? {
        val record = http.getJson("$SITE$path.json")?.let { followMerge(it, path) } ?: return null
        if (record.editionKey() == null) throw SourceException("The edition has no valid key")
        if (isbn != null && !record.isEditionOf(isbn)) return null
        val workKey = record.workKey()
        return toEdition(record, isbn?.value, findWork(workKey, record, indexed = workKey?.let { findIndexedWork(it) }))
    }

    /** Returns `null` when [record] isn't an edition. */
    private suspend fun followMerge(record: JsonObject, path: String): JsonObject? {
        var edition = record
        // The record of an edition that Open Library merged into another one.
        if (record.type() == "/type/redirect") {
            val target = record.editionKey("location")
                ?: throw SourceException("The redirect of a merged edition has no valid location")
            edition = http.getJson("$SITE/books/$target.json") ?: return null
        }
        return edition.takeIf { it.type() == "/type/edition" }
    }

    /** The end of the time without the Books API. */
    @Volatile
    private var singleRequestsUntil: ComparableTimeMark? = null

    private val hasBooksApi get() = singleRequestsUntil?.hasPassedNow() != false

    override val batchSize get() = if (hasBooksApi) 50 else 1

    // The rate limit makes the pauses.
    override val batchPause = Duration.ZERO

    /**
     * Uses the [Books API](https://openlibrary.org/dev/docs/api/books), because it returns the same record for each ISBN
     * as [findByIsbn]. The search returns only one edition of each work.
     *
     * The documentation says that the Books API can disappear. Then each ISBN has its own requests, as in [findByIsbn].
     */
    override suspend fun findAllByIsbn(isbns: List<Isbn13>): Map<Isbn13, Answer<SourceEdition?>> {
        if (!hasBooksApi) return isbns.associateWith { Answer.Value(fetch("/isbn/$it", it)) }
        val parameters = mapOf("bibkeys" to isbns.joinToString(",") { "ISBN:$it" }, "jscmd" to "details", "format" to "json")
        val answer = try {
            http.getJson("$SITE/api/books", parameters)
        } catch (e: SourceStatusException) {
            if (e.status != 410) throw e
            null
        } ?: useSingleRequests()
        if (answer.isEmpty()) checkNoMatch(isbns)
        val unreadable = mutableSetOf<Isbn13>()
        val records = isbns.associateWith { isbn ->
            val record = answer.obj("ISBN:$isbn")?.obj("details") ?: return@associateWith null
            if (record.type() == "/type/redirect" && record.editionKey("location") == null) {
                unreadable += isbn
                return@associateWith null
            }
            val edition = followMerge(record, "/isbn/$isbn") ?: return@associateWith null
            if (edition.editionKey() == null) unreadable += isbn
            edition.takeIf { it.isEditionOf(isbn) }
        }
        val works = findIndexedWorks(records.values.mapNotNull { it?.workKey() }.distinct())
        return records.mapValues { (isbn, record) ->
            when {
                isbn in unreadable -> Answer.Unavailable
                record == null -> Answer.Value(null)
                else -> {
                    val workKey = record.workKey()
                    Answer.Value(toEdition(record, isbn.value, findWork(workKey, record, works[workKey])))
                }
            }
        }
    }

    /**
     * The catalog stores the edition for the ISBN for good, so the record must have the ISBN. Open Library finds an ISBN
     * only in the records that have it, so another record is an error, for example after a wrong merge.
     */
    private fun JsonObject.isEditionOf(isbn: Isbn13): Boolean = hasIsbn(isbn).also { has ->
        if (!has) {
            log.warn("An edition of Open Library doesn't have the requested ISBN")
            log.debug("The edition {} doesn't have the ISBN {}", string("key"), isbn)
        }
    }

    private fun useSingleRequests(): Nothing {
        singleRequestsUntil = timeSource.markNow() + BOOKS_API_CHECK
        log.error(
            "The Books API of Open Library doesn't exist any more. Lists of ISBNs need requests for single books now, " +
                "so they are slow. The next check is in {}.",
            BOOKS_API_CHECK,
        )
        throw BatchNotSupportedException("The Books API doesn't exist")
    }

    /** The Books API also returns an empty answer with the status 200 after an error in its server. */
    private suspend fun checkNoMatch(isbns: List<Isbn13>) {
        val found = search(isbns.joinToString(" OR ", "isbn:(", ")"), limit = 1, fields = "key")
        if (found.isNotEmpty()) throw SourceException("The Books API returned no editions, but the search has one")
    }

    private suspend fun findIndexedWorks(keys: List<String>): Map<String, JsonObject> {
        if (keys.isEmpty()) return emptyMap()
        val query = keys.joinToString(" OR ", "key:(", ")") { "\"/works/$it\"" }
        return search(query, keys.size, WORK_FIELDS).mapNotNull { work ->
            work.key("key", "/works/", WORK_KEY)?.let { it to work }
        }.toMap()
    }

    private suspend fun toEdition(record: JsonObject, isbn: String?, work: Work): SourceEdition? {
        val key = record.editionKey() ?: return null
        val workKey = record.workKey()
        val title = record.string("title") ?: work.title ?: return null
        val isbns = parseIsbns(listOfNotNull(isbn) + record.strings("isbn_13") + record.strings("isbn_10"))
        val size = record.string("physical_dimensions")?.let(::parseSize)
        return SourceEdition(
            source = source,
            key = key,
            workKey = workKey ?: key,
            workTitle = work.title ?: title,
            data = EditionData(
                title = title,
                subtitle = record.string("subtitle"),
                authors = work.authors,
                publisher = record.strings("publishers").firstOrNull(),
                publishDate = record.string("publish_date")?.let(::parsePublishDate)?.toString(),
                pageCount = parsePageCount(record.int("number_of_pages")),
                language = record.objects("languages").firstNotNullOfOrNull { it.key("key", "/languages/", ANY) }
                    ?.let(::parseLanguage),
                heightMm = size?.heightMm,
                widthMm = size?.widthMm,
                thicknessMm = size?.thicknessMm,
                isbn13 = isbns.firstOrNull(),
            ),
            isbns = isbns,
            // A deleted cover has the ID -1. Without default=false, a missing cover is a blank image.
            coverUrl = record.longs("covers").firstOrNull { it > 0 }?.let { "$COVERS/b/id/$it-L.jpg?default=false" },
        )
    }

    private class Work(val title: String?, val authors: List<String>)

    /**
     * Finds the title of the work and the names of the authors. The search has all of them in one answer. When
     * it fails or doesn't have the work yet, the names come from the records of the authors.
     *
     * @param indexed the work in the search
     */
    private suspend fun findWork(key: String?, edition: JsonObject, indexed: JsonObject?): Work {
        val title = indexed?.string("title")
        indexed?.strings("author_name")?.ifEmpty { null }?.let { return Work(title, it.distinct()) }
        val authors = findAuthors(edition.objects("authors"))
        if (authors.isNotEmpty() || key == null || indexed != null) return Work(title, authors)
        val record = http.getJson("$SITE/works/$key.json") ?: return Work(null, emptyList())
        return Work(record.string("title"), findAuthors(record.objects("authors").mapNotNull { it.obj("author") }))
    }

    private suspend fun findIndexedWork(key: String): JsonObject? = withActiveTimeoutOrNull(WORK_SEARCH_TIME) {
        try {
            search("key:\"/works/$key\"", limit = 1, WORK_FIELDS).firstOrNull()
        } catch (e: IOException) {
            log.warn("The search for a work failed: {}", e.logText())
            null
        }
    }

    private suspend fun findAuthors(authors: List<JsonObject>): List<String> {
        // Only the Books API has the names in the edition.
        authors.mapNotNull { it.string("name") }.ifEmpty { null }?.let { return it }
        return authors.mapNotNull { it.key("key", "/authors/", AUTHOR_KEY) }.take(MAX_AUTHOR_REQUESTS)
            .mapNotNull { http.getJson("$SITE/authors/$it.json")?.string("name") }
    }

    override suspend fun search(words: String, limit: Int): List<Candidate> =
        search(words, limit, SEARCH_FIELDS).mapNotNull { work ->
            // Each work has the edition that matches best.
            val edition = work.obj("editions")?.objects("docs")?.firstOrNull() ?: return@mapNotNull null
            val key = edition.editionKey()
            val title = edition.string("title") ?: work.string("title")
            if (key == null || title == null) return@mapNotNull null
            Candidate(
                source = source,
                sourceKey = key,
                title = title,
                authors = work.strings("author_name").distinct(),
                publishYear = edition.strings("publish_date").firstNotNullOfOrNull(::parsePublishDate)?.year,
                isbn13 = parseIsbns(edition.strings("isbn")).firstOrNull(),
                publisher = edition.strings("publisher").firstOrNull(),
            )
        }

    private suspend fun search(query: String, limit: Int, fields: String): List<JsonObject> {
        val answer = http.getJson("$SITE/search.json", mapOf("q" to query, "fields" to fields, "limit" to limit))
        if (answer == null || "docs" !in answer) throw SourceException("The search result has no list")
        return answer.objects("docs")
    }

    private companion object {
        const val SITE = "https://openlibrary.org"
        const val COVERS = "https://covers.openlibrary.org"
        const val MAX_AUTHOR_REQUESTS = 3

        /** Leaves time for the other requests when the search is slow. */
        val WORK_SEARCH_TIME = 2.5.seconds
        val BOOKS_API_CHECK = 6.hours
        const val WORK_FIELDS = "key,title,author_name"
        const val SEARCH_FIELDS = "key,title,author_name,editions,editions.key,editions.title,editions.isbn," +
            "editions.publisher,editions.publish_date"
        private val log = LoggerFactory.getLogger(OpenLibrary::class.java)
    }
}

/** Also accepts a field with more text than the ISBN. */
private fun JsonObject.hasIsbn(isbn: Isbn13): Boolean {
    val forms = listOfNotNull(isbn.value, isbn.toIsbn10())
    val texts = (strings("isbn_13") + strings("isbn_10")).map { text -> text.filter { it.isLetterOrDigit() }.uppercase() }
    return texts.any { text -> forms.any { it in text } }
}

private fun JsonObject.workKey(): String? = objects("works").firstNotNullOfOrNull { it.key("key", "/works/", WORK_KEY) }

private fun JsonObject.type(): String? = obj("type")?.string("key")

private val WORK_KEY = Regex("OL[1-9][0-9]{0,11}W")
private val AUTHOR_KEY = Regex("OL[1-9][0-9]{0,11}A")
private val ANY = Regex(".*")

private fun JsonObject.editionKey(field: String = "key"): String? =
    key(field, "/books/", ANY)?.let { validateOpenLibraryKey(it).valueOrNull() }

/**
 * Returns the key without its [prefix], for example `OL45804W` for `/works/OL45804W`. A key becomes a part of
 * an address, so a key with another [format] is absent.
 */
private fun JsonObject.key(field: String, prefix: String, format: Regex): String? =
    string(field)?.takeIf { it.startsWith(prefix) }?.removePrefix(prefix)?.takeIf(format::matches)
