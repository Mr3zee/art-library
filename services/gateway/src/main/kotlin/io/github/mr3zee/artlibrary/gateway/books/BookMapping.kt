package io.github.mr3zee.artlibrary.gateway.books

import com.google.protobuf.kotlin.toInstant
import io.github.mr3zee.artlibrary.api.books.BookBatch
import io.github.mr3zee.artlibrary.api.books.BookBatchResult
import io.github.mr3zee.artlibrary.api.books.BookBatchResultState
import io.github.mr3zee.artlibrary.api.books.BookBatchState
import io.github.mr3zee.artlibrary.api.books.BookBatchSummary
import io.github.mr3zee.artlibrary.api.books.BookCandidate
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.catalog.v1.Cover
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.EditionCandidate
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatch
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchResult
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchResultState
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchState
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchSummary
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.domain.ManualEdition
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateManualEdition
import io.github.mr3zee.artlibrary.gateway.orBadRequest
import io.github.mr3zee.artlibrary.catalog.v1.ManualEdition as ProtoManualEdition

// The generated property of an `optional` field is never null: only `presence` shows a missing value.
internal fun Edition.toApi() = BookEdition(
    id = id,
    title = title,
    subtitle = subtitle.takeIf { presence.hasSubtitle },
    authors = authors,
    publisher = publisher.takeIf { presence.hasPublisher },
    publishDate = publishDate.takeIf { presence.hasPublishDate },
    pageCount = pageCount.takeIf { presence.hasPageCount },
    language = language.takeIf { presence.hasLanguage },
    heightMm = heightMm.takeIf { presence.hasHeightMm },
    widthMm = widthMm.takeIf { presence.hasWidthMm },
    thicknessMm = thicknessMm.takeIf { presence.hasThicknessMm },
    isbn10 = isbn10.takeIf { presence.hasIsbn10 },
    isbn13 = isbn13.takeIf { presence.hasIsbn13 },
    cover = if (presence.hasCover) cover.toApi() else null,
    source = source.toApi(),
    sourceKey = sourceKey,
)

internal fun Cover.toApi() = RecordCover(
    key = key,
    coverUrl = "/api/v1/covers/$key",
    smallUrl = "/api/v1/covers/$key?size=small",
    mediumUrl = "/api/v1/covers/$key?size=medium",
    width = width,
    height = height,
    dominantColors = dominantColors,
)

private fun EditionSource.toApi(): BookSource = when (this) {
    EditionSource.OPEN_LIBRARY -> BookSource.OPEN_LIBRARY
    EditionSource.GOOGLE_BOOKS -> BookSource.GOOGLE_BOOKS
    EditionSource.MANUAL -> BookSource.MANUAL
    EditionSource.UNSPECIFIED, is EditionSource.UNRECOGNIZED -> error("The catalog returned the source $this.")
}

internal fun EditionCandidate.toApi() = BookCandidate(
    source = source.toApi(),
    sourceKey = sourceKey,
    title = title,
    authors = authors,
    publishYear = publishYear.takeIf { presence.hasPublishYear },
    isbn13 = isbn13.takeIf { presence.hasIsbn13 },
    publisher = publisher.takeIf { presence.hasPublisher },
)

internal fun IsbnBatch.toApi() = BookBatch(
    id = id,
    state = state.toApi(),
    results = results.map { it.toApi() },
    cursor = cursor,
    coversSettled = coversSettled,
)

internal fun IsbnBatchSummary.toApi() = BookBatchSummary(
    id = id,
    state = state.toApi(),
    startedAt = startedAt.toInstant(),
    resultCount = resultCount,
    pendingCount = pendingCount,
    coversSettled = coversSettled,
)

private fun IsbnBatchState.toApi(): BookBatchState = when (this) {
    IsbnBatchState.RUNNING -> BookBatchState.RUNNING
    IsbnBatchState.FINISHED -> BookBatchState.FINISHED
    IsbnBatchState.CANCELED -> BookBatchState.CANCELED
    IsbnBatchState.UNSPECIFIED, is IsbnBatchState.UNRECOGNIZED -> error("The catalog returned the state $this.")
}

private fun IsbnBatchResult.toApi() = BookBatchResult(
    isbn13 = isbn13,
    state = when (state) {
        IsbnBatchResultState.PENDING -> BookBatchResultState.PENDING
        IsbnBatchResultState.FOUND -> BookBatchResultState.FOUND
        IsbnBatchResultState.NOT_FOUND -> BookBatchResultState.NOT_FOUND
        IsbnBatchResultState.UNAVAILABLE -> BookBatchResultState.UNAVAILABLE
        IsbnBatchResultState.CANCELED -> BookBatchResultState.CANCELED
        IsbnBatchResultState.UNSPECIFIED, is IsbnBatchResultState.UNRECOGNIZED ->
            error("The catalog returned the state $state.")
    },
    edition = if (presence.hasEdition) edition.toApi() else null,
)

/** Checks and normalizes the values. */
internal fun ManualBookRequest.toProto(): ProtoManualEdition {
    val values = validateManualEdition(
        ManualEdition(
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
        ),
    ).orBadRequest()
    val cover = optionalText(coverKey)
    return ProtoManualEdition {
        title = values.title
        values.subtitle?.let { subtitle = it }
        authors = values.authors
        values.publisher?.let { publisher = it }
        values.publishDate?.let { publishDate = it }
        values.pageCount?.let { pageCount = it }
        values.language?.let { language = it }
        values.heightMm?.let { heightMm = it }
        values.widthMm?.let { widthMm = it }
        values.thicknessMm?.let { thicknessMm = it }
        values.isbn13?.let { isbn13 = it }
        cover?.let { coverKey = it }
    }
}
