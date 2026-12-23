package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.catalog.core.Answer
import io.github.mr3zee.artlibrary.catalog.core.Candidate
import io.github.mr3zee.artlibrary.catalog.core.EditionData
import io.github.mr3zee.artlibrary.catalog.core.EditionSource
import io.github.mr3zee.artlibrary.catalog.core.SourceEdition
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.validateGoogleBooksKey
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlinx.serialization.json.JsonObject
import kotlin.time.Duration.Companion.seconds

/** The [API of Google Books](https://developers.google.com/books/docs/v1/using). */
internal class GoogleBooks(private val http: SourceHttp, private val apiKey: String) : BookSource {
    override val source = EditionSource.GOOGLE_BOOKS
    override val name = "Google Books"

    override suspend fun findByIsbn(isbn: Isbn13): SourceEdition? {
        // The search can also return volumes that only mention the ISBN.
        val volume = searchVolumes("isbn:$isbn", limit = 5)
            .firstOrNull { isbn.value in it.info().isbns() } ?: return null
        // Only the record of one volume has the size of the book and the large covers.
        val edition = volume.key()?.let { findByKey(it) } ?: return null
        return edition.copy(data = edition.data.copy(isbn13 = isbn.value), isbns = edition.isbns + isbn.value)
    }

    // The API has no request for several ISBNs.
    override val batchSize = 1
    override val batchPause = 1.seconds

    override suspend fun findAllByIsbn(isbns: List<Isbn13>): Map<Isbn13, Answer<SourceEdition?>> =
        isbns.associateWith { Answer.Value(findByIsbn(it)) }

    override suspend fun findByKey(key: String): SourceEdition? {
        val volume = get("$VOLUMES/$key") ?: return null
        val id = volume.key() ?: throw SourceException("The volume has no ID")
        val info = volume.info()
        val title = info.string("title") ?: return null
        val isbns = info.isbns()
        val size = info.obj("dimensions")
        return SourceEdition(
            source = source,
            key = id,
            // Google Books has no works.
            workKey = id,
            workTitle = title,
            data = EditionData(
                title = title,
                subtitle = info.string("subtitle"),
                authors = info.strings("authors"),
                publisher = info.string("publisher"),
                publishDate = info.string("publishedDate")?.let(::parsePublishDate)?.toString(),
                pageCount = parsePageCount(info.int("pageCount")),
                language = info.string("language")?.let(::parseLanguage),
                heightMm = size?.string("height")?.let(::parseCentimeters),
                widthMm = size?.string("width")?.let(::parseCentimeters),
                thicknessMm = size?.string("thickness")?.let(::parseCentimeters),
                isbn13 = isbns.firstOrNull(),
            ),
            isbns = isbns,
            coverUrl = info.obj("imageLinks")?.let { links -> COVER_SIZES.firstNotNullOfOrNull(links::string) }
                // The parameter adds a drawing of a turned page corner to the image.
                ?.replace("&edge=curl", "")
                ?.replaceFirst("http://", "https://"),
        )
    }

    override suspend fun search(words: String, limit: Int): List<Candidate> =
        searchVolumes(words, limit, mapOf("printType" to "books")).mapNotNull { volume ->
            val info = volume.info()
            val key = volume.key()
            val title = info.string("title")
            if (key == null || title == null) return@mapNotNull null
            Candidate(
                source = source,
                sourceKey = key,
                title = title,
                authors = info.strings("authors"),
                publishYear = info.string("publishedDate")?.let(::parsePublishDate)?.year,
                isbn13 = info.isbns().firstOrNull(),
                publisher = info.string("publisher"),
            )
        }

    private suspend fun searchVolumes(
        query: String,
        limit: Int,
        parameters: Map<String, Any> = emptyMap(),
    ): List<JsonObject> {
        val all = mapOf("q" to query, "maxResults" to limit.coerceAtMost(MAX_RESULTS)) + parameters
        val answer = get(VOLUMES, all) ?: throw SourceException("The search doesn't exist")
        // Without a match, the answer has no list.
        return answer.objects("items")
    }

    // A key in the address would be in the traces.
    private suspend fun get(url: String, parameters: Map<String, Any> = emptyMap()): JsonObject? =
        http.getJson(url, parameters, headers = mapOf("X-Goog-Api-Key" to apiKey))

    private companion object {
        const val VOLUMES = "https://www.googleapis.com/books/v1/volumes"
        const val MAX_RESULTS = 40

        /** The best size for a book on a shelf first. */
        val COVER_SIZES = listOf("large", "medium", "extraLarge", "small", "thumbnail", "smallThumbnail")
    }
}

private fun JsonObject.key(): String? = string("id")?.let { validateGoogleBooksKey(it).valueOrNull() }

private fun JsonObject.info(): JsonObject = obj("volumeInfo") ?: JsonObject(emptyMap())

private fun JsonObject.isbns(): Set<String> = parseIsbns(
    objects("industryIdentifiers").filter { it.string("type") in setOf("ISBN_13", "ISBN_10") }
        .sortedByDescending { it.string("type") }
        .mapNotNull { it.string("identifier") },
)
