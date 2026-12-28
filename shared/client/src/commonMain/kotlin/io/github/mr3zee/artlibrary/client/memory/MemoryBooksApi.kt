package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.api.books.BookBatch
import io.github.mr3zee.artlibrary.api.books.BookBatchSummary
import io.github.mr3zee.artlibrary.api.books.BookCandidate
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.domain.ManualEdition
import io.github.mr3zee.artlibrary.domain.clothPalette
import io.github.mr3zee.artlibrary.domain.describe
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateGoogleBooksKey
import io.github.mr3zee.artlibrary.domain.validateManualEdition
import io.github.mr3zee.artlibrary.domain.validateOpenLibraryKey
import io.github.mr3zee.artlibrary.domain.validateSearchLimit
import io.github.mr3zee.artlibrary.domain.validateSearchQuery
import kotlin.io.encoding.Base64
import kotlin.time.Duration

internal class MemoryBooksApi(
    private val state: MemoryState,
    private val call: MemoryCalls,
    batchDelay: Duration = Duration.ZERO,
) : BooksApi {
    private val batches = MemoryBatches(state, batchDelay)

    private fun askSources() {
        if (!state.failsNextLookup) return
        state.failsNextLookup = false
        fail(503, ApiErrorCode.SERVICE_UNAVAILABLE, "The book sources don't answer.")
    }

    override suspend fun lookup(isbn: String): BookEdition = call {
        state.session()
        askSources()
        val isbn13 = when (val result = Isbn13.parse(isbn)) {
            is IsbnParseResult.Valid -> result.isbn.value
            is IsbnParseResult.Invalid -> fail(400, ApiErrorCode.INVALID_ISBN, result.error.describe(isbn))
        }
        val edition = state.sourceEditions.find { it.isbn13 == isbn13 }
            ?: fail(404, ApiErrorCode.EDITION_NOT_FOUND, "No edition has the ISBN $isbn13.")
        state.store(edition)
    }

    override suspend fun search(query: String, limit: Int): List<BookCandidate> = call {
        state.session()
        askSources()
        val words = validateSearchQuery(query).orBadRequest().lowercase().split(' ').filter { it.isNotEmpty() }
        val size = validateSearchLimit(limit).orBadRequest()
        state.sourceEditions
            .filter { edition ->
                val text = (edition.authors + edition.title).joinToString(" ").lowercase()
                words.all { it in text }
            }
            .sortedByDescending { it.title.lowercase().startsWith(words.first()) }
            .take(size)
            .map { it.toCandidate() }
    }

    override suspend fun importBook(request: ImportBookRequest): BookEdition = call {
        state.session()
        val key = when (request.source) {
            BookSource.OPEN_LIBRARY -> validateOpenLibraryKey(request.sourceKey).orBadRequest()
            BookSource.GOOGLE_BOOKS -> validateGoogleBooksKey(request.sourceKey).orBadRequest()
            BookSource.MANUAL, BookSource.UNKNOWN -> badRequest("The source ${request.source} has no import.")
        }
        val edition = state.sourceEditions.find { it.source == request.source && it.sourceKey == key }
            ?: fail(404, ApiErrorCode.EDITION_NOT_FOUND, "The source doesn't have this edition.")
        state.store(edition)
    }

    override suspend fun createManual(request: ManualBookRequest): BookEdition = call {
        val session = state.session()
        state.requirePlaceToday(session.account.id)
        val edition = manualEdition(state.nextId("edition"), request)
        state.editions[edition.id] = StoredEdition(edition, createdBy = session.account.id, state.clock.now())
        edition
    }

    override suspend fun updateManual(editionId: String, request: ManualBookRequest): BookEdition = call {
        val session = state.session()
        val values = validateManualEdition(request.toDomain()).orBadRequest()
        val stored = state.editions[editionId]
            ?: fail(404, ApiErrorCode.EDITION_NOT_FOUND, "This edition doesn't exist.")
        if (stored.createdBy != session.account.id) {
            fail(403, ApiErrorCode.FORBIDDEN, "Only the account that created the edition can change it.", ApiErrorReason.OTHER_CREATOR)
        }
        val edition = values.toEdition(editionId, cover(request.coverKey))
        state.editions[editionId] = StoredEdition(edition, stored.createdBy, stored.createdAt)
        edition
    }

    override suspend fun uploadCover(content: ByteArray, contentType: String): RecordCover = call {
        val account = state.session().account.id
        if (contentType !in BookLimits.COVER_CONTENT_TYPES) {
            fail(415, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE, "A cover is a JPEG, PNG, or WebP image.", ApiErrorReason.COVER_WRONG_TYPE)
        }
        if (content.size > BookLimits.COVER_MAX_BYTES) {
            val limit = ApiErrorValues(max = BookLimits.COVER_MAX_MEGABYTES)
            fail(413, ApiErrorCode.PAYLOAD_TOO_LARGE, "The cover is larger than 2 MiB.", ApiErrorReason.COVER_TOO_LARGE, limit)
        }
        if (content.isEmpty()) fail(400, ApiErrorCode.INVALID_COVER, "The cover is empty.", ApiErrorReason.COVER_EMPTY)
        if (!content.isImage(contentType)) {
            fail(400, ApiErrorCode.INVALID_COVER, "The file isn't a valid image of the type $contentType.", ApiErrorReason.COVER_NOT_READABLE)
        }
        val hash = content.contentHashCode()
        val key = "cover-${hash.toUInt().toString(16)}-${content.size}"
        state.uploads.getOrPut(account, ::mutableSetOf) += key
        state.covers.getOrPut(key) {
            val size = pictureSizeOf(content) ?: PictureSize(400, 600)
            RecordCover(
                key = key,
                coverUrl = "data:$contentType;base64,${Base64.encode(content)}",
                width = size.width,
                height = size.height,
                dominantColors = listOf(clothPalette[hash.mod(clothPalette.size)].toString()),
            )
        }
    }

    override suspend fun startBatch(isbns: List<String>, key: String?): BookBatch = call {
        askSources()
        batches.start(isbns, key)
    }

    override suspend fun getBatch(batchId: String, cursor: String?): BookBatch = call { batches.get(batchId, cursor) }

    override suspend fun listBatches(): List<BookBatchSummary> = call { batches.list() }

    override suspend fun cancelBatch(batchId: String): BookBatch = call { batches.cancel(batchId) }

    private fun manualEdition(id: String, request: ManualBookRequest): BookEdition =
        validateManualEdition(request.toDomain()).orBadRequest().toEdition(id, cover(request.coverKey))

    private fun cover(key: String?): RecordCover? = optionalText(key)?.let {
        state.covers[it] ?: conflict(ApiErrorCode.COVER_NOT_FOUND, "The cover doesn't exist. Upload it again.")
    }
}

private fun BookEdition.toCandidate() = BookCandidate(
    source = source,
    sourceKey = sourceKey,
    title = title,
    authors = authors,
    publishYear = publishDate?.take(4)?.toInt(),
    isbn13 = isbn13,
    publisher = publisher,
)

private fun ManualBookRequest.toDomain() = ManualEdition(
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

private fun ManualEdition.toEdition(id: String, cover: RecordCover?) = BookEdition(
    id = id,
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
    isbn10 = (isbn13?.let(Isbn13::parse) as? IsbnParseResult.Valid)?.isbn?.toIsbn10(),
    isbn13 = isbn13,
    cover = cover,
    source = BookSource.MANUAL,
    sourceKey = id,
)

/** Checks only the first bytes. */
private fun ByteArray.isImage(contentType: String): Boolean = when (contentType) {
    "image/jpeg" -> hasBytes(0, 0xff, 0xd8, 0xff)
    "image/png" -> hasBytes(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
    // "RIFF", the size, "WEBP".
    "image/webp" -> hasBytes(0, 0x52, 0x49, 0x46, 0x46) && hasBytes(8, 0x57, 0x45, 0x42, 0x50)
    else -> false
}

private fun ByteArray.hasBytes(offset: Int, vararg expected: Int): Boolean =
    size >= offset + expected.size && expected.indices.all { this[offset + it] == expected[it].toByte() }
