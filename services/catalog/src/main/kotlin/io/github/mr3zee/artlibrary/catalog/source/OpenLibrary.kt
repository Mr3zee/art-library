package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.catalog.core.Candidate
import io.github.mr3zee.artlibrary.catalog.core.EditionData
import io.github.mr3zee.artlibrary.catalog.core.EditionSource
import io.github.mr3zee.artlibrary.catalog.core.SourceEdition
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.validateOpenLibraryKey
import io.github.mr3zee.artlibrary.domain.valueOrNull
import io.ktor.client.request.parameter
import kotlinx.serialization.json.JsonObject

/** The [API of Open Library](https://openlibrary.org/developers/api). */
internal class OpenLibrary(private val http: SourceHttp) : BookSource {
    override val source = EditionSource.OPEN_LIBRARY
    override val name = "Open Library"

    // This address redirects to the address of the edition.
    override suspend fun findByIsbn(isbn: Isbn13): SourceEdition? = findAt("/isbn/$isbn", isbn.value)

    override suspend fun findByKey(key: String): SourceEdition? = findAt("/books/$key", isbn = null)

    private suspend fun findAt(path: String, isbn: String?): SourceEdition? {
        var record = http.getJson("$SITE$path.json") ?: return null
        // The record of an edition that Open Library merged into another one.
        if (record.type() == "/type/redirect") {
            val location = record.string("location") ?: throw SourceException("The redirect of $path has no location")
            record = http.getJson("$SITE$location.json") ?: return null
        }
        return if (record.type() == "/type/edition") toEdition(record, isbn) else null
    }

    private suspend fun toEdition(record: JsonObject, isbn: String?): SourceEdition? {
        val key = record.key("/books/")?.let { validateOpenLibraryKey(it).valueOrNull() }
            ?: throw SourceException("The edition has no key")
        val workKey = record.objects("works").firstNotNullOfOrNull { it.key("/works/") }
        val work = workKey?.let { findWork(it) }
        val title = record.string("title") ?: work?.string("title") ?: return null
        val isbns = parseIsbns(listOfNotNull(isbn) + record.strings("isbn_13") + record.strings("isbn_10"))
        val size = record.string("physical_dimensions")?.let(::parseSize)
        return SourceEdition(
            source = source,
            key = key,
            workKey = workKey ?: key,
            workTitle = work?.string("title") ?: title,
            data = EditionData(
                title = title,
                subtitle = record.string("subtitle"),
                authors = work?.strings("author_name")?.ifEmpty { null }?.distinct() ?: findAuthors(record),
                publisher = record.strings("publishers").firstOrNull(),
                publishDate = record.string("publish_date")?.let(::parsePublishDate)?.toString(),
                pageCount = parsePageCount(record.int("number_of_pages")),
                language = record.objects("languages").firstNotNullOfOrNull { it.key("/languages/") }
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

    /** The search has the names of all authors in one answer. The record of the work has only their keys. */
    private suspend fun findWork(key: String): JsonObject? =
        search("key:\"/works/$key\"", limit = 1, fields = "key,title,author_name").firstOrNull()

    /** The search index doesn't have a new work yet, and an edition can be without a work. */
    private suspend fun findAuthors(edition: JsonObject): List<String> =
        edition.objects("authors").mapNotNull { it.key("/authors/") }.take(MAX_AUTHOR_REQUESTS)
            .mapNotNull { http.getJson("$SITE/authors/$it.json")?.string("name") }

    override suspend fun search(words: String, limit: Int): List<Candidate> =
        search(words, limit, SEARCH_FIELDS).mapNotNull { work ->
            // Each work has the edition that matches best.
            val edition = work.obj("editions")?.objects("docs")?.firstOrNull() ?: return@mapNotNull null
            val key = edition.key("/books/")?.let { validateOpenLibraryKey(it).valueOrNull() }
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
        val answer = http.getJson("$SITE/search.json") {
            parameter("q", query)
            parameter("fields", fields)
            parameter("limit", limit)
        }
        if (answer == null || "docs" !in answer) throw SourceException("The search result has no list")
        return answer.objects("docs")
    }

    private companion object {
        const val SITE = "https://openlibrary.org"
        const val COVERS = "https://covers.openlibrary.org"
        const val MAX_AUTHOR_REQUESTS = 3
        const val SEARCH_FIELDS = "key,title,author_name,editions,editions.key,editions.title,editions.isbn," +
            "editions.publisher,editions.publish_date"
    }
}

private fun JsonObject.type(): String? = obj("type")?.string("key")

/** Returns the key without its [prefix], for example `OL45804W` for `/works/OL45804W`. */
private fun JsonObject.key(prefix: String): String? =
    string("key")?.takeIf { it.startsWith(prefix) }?.removePrefix(prefix)
