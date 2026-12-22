package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.catalog.core.Candidate
import io.github.mr3zee.artlibrary.catalog.core.EditionData
import io.github.mr3zee.artlibrary.catalog.core.EditionSource
import io.github.mr3zee.artlibrary.catalog.core.QueueClock
import io.github.mr3zee.artlibrary.catalog.core.SourceEdition
import io.github.mr3zee.artlibrary.catalog.core.withActiveTimeoutOrNull
import io.github.mr3zee.artlibrary.catalog.core.withCauses
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.validateOpenLibraryKey
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlinx.coroutines.sync.Mutex
import kotlinx.serialization.json.JsonObject
import org.slf4j.LoggerFactory
import java.io.IOException
import kotlin.time.Duration.Companion.seconds

/** The [API of Open Library](https://openlibrary.org/developers/api). */
internal class OpenLibrary(private val http: SourceHttp) : BookSource {
    override val source = EditionSource.OPEN_LIBRARY
    override val name = "Open Library"

    /**
     * An edition needs several requests. When many editions share the rate limit, all of them get slow and run out
     * of time. So the service gets one edition at a time, in the order of the calls.
     */
    private val turn = Mutex()

    // This address redirects to the address of the edition.
    override suspend fun findByIsbn(isbn: Isbn13): SourceEdition? = findAt("/isbn/$isbn", isbn.value)

    override suspend fun findByKey(key: String): SourceEdition? = findAt("/books/$key", isbn = null)

    private suspend fun findAt(path: String, isbn: String?): SourceEdition? {
        QueueClock.queue { turn.lock() }
        return try {
            fetch(path, isbn)
        } finally {
            turn.unlock()
        }
    }

    private suspend fun fetch(path: String, isbn: String?): SourceEdition? {
        var record = http.getJson("$SITE$path.json") ?: return null
        // The record of an edition that Open Library merged into another one.
        if (record.type() == "/type/redirect") {
            val target = record.editionKey("location")
                ?: throw SourceException("The redirect of $path has no valid location")
            record = http.getJson("$SITE/books/$target.json") ?: return null
        }
        return if (record.type() == "/type/edition") toEdition(record, isbn) else null
    }

    private suspend fun toEdition(record: JsonObject, isbn: String?): SourceEdition? {
        val key = record.editionKey() ?: throw SourceException("The edition has no valid key")
        val workKey = record.objects("works").firstNotNullOfOrNull { it.key("key", "/works/", WORK_KEY) }
        val work = findWork(workKey, record)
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
     */
    private suspend fun findWork(key: String?, edition: JsonObject): Work {
        val indexed = key?.let { findIndexedWork(it) }
        val title = indexed?.string("title")
        indexed?.strings("author_name")?.ifEmpty { null }?.let { return Work(title, it.distinct()) }
        val authors = findAuthors(edition.objects("authors"))
        if (authors.isNotEmpty() || key == null || indexed != null) return Work(title, authors)
        val record = http.getJson("$SITE/works/$key.json") ?: return Work(null, emptyList())
        return Work(record.string("title"), findAuthors(record.objects("authors").mapNotNull { it.obj("author") }))
    }

    private suspend fun findIndexedWork(key: String): JsonObject? = withActiveTimeoutOrNull(WORK_SEARCH_TIME) {
        try {
            search("key:\"/works/$key\"", limit = 1, fields = "key,title,author_name").firstOrNull()
        } catch (e: IOException) {
            log.warn("The search for the work {} failed: {}", key, e.withCauses())
            null
        }
    }

    private suspend fun findAuthors(authors: List<JsonObject>): List<String> =
        authors.mapNotNull { it.key("key", "/authors/", AUTHOR_KEY) }.take(MAX_AUTHOR_REQUESTS)
            .mapNotNull { http.getJson("$SITE/authors/$it.json")?.string("name") }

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
        const val SEARCH_FIELDS = "key,title,author_name,editions,editions.key,editions.title,editions.isbn," +
            "editions.publisher,editions.publish_date"
        private val log = LoggerFactory.getLogger(OpenLibrary::class.java)
    }
}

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
