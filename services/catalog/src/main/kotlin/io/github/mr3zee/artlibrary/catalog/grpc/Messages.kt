package io.github.mr3zee.artlibrary.catalog.grpc

import com.google.protobuf.kotlin.toTimestamp
import io.github.mr3zee.artlibrary.catalog.core.BatchResult
import io.github.mr3zee.artlibrary.catalog.core.BatchResultState
import io.github.mr3zee.artlibrary.catalog.core.BatchState
import io.github.mr3zee.artlibrary.catalog.core.BatchSummary
import io.github.mr3zee.artlibrary.catalog.core.Candidate
import io.github.mr3zee.artlibrary.catalog.core.Cover
import io.github.mr3zee.artlibrary.catalog.core.Edition
import io.github.mr3zee.artlibrary.catalog.core.EditionSource
import io.github.mr3zee.artlibrary.catalog.core.IsbnBatch
import io.github.mr3zee.artlibrary.catalog.cover.CoverSize
import io.github.mr3zee.artlibrary.catalog.v1.EditionCandidate
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchResult
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchResultState
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchState
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchSummary
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.domain.ManualEdition
import io.github.mr3zee.artlibrary.catalog.v1.Cover as ProtoCover
import io.github.mr3zee.artlibrary.catalog.v1.CoverSize as ProtoCoverSize
import io.github.mr3zee.artlibrary.catalog.v1.Edition as ProtoEdition
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource as ProtoSource
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatch as ProtoBatch
import io.github.mr3zee.artlibrary.catalog.v1.ManualEdition as ProtoManualEdition

// An assignment to an `optional` field makes it present, so an absent value has no assignment.

internal fun Edition.toProto() = ProtoEdition {
    id = this@toProto.id
    workId = this@toProto.workId
    source = this@toProto.source.toProto()
    sourceKey = this@toProto.sourceKey
    title = data.title
    authors = data.authors
    data.subtitle?.let { subtitle = it }
    data.publisher?.let { publisher = it }
    data.publishDate?.let { publishDate = it }
    data.pageCount?.let { pageCount = it }
    data.language?.let { language = it }
    data.heightMm?.let { heightMm = it }
    data.widthMm?.let { widthMm = it }
    data.thicknessMm?.let { thicknessMm = it }
    data.isbn13?.let { isbn ->
        isbn13 = isbn
        (Isbn13.parse(isbn) as? IsbnParseResult.Valid)?.isbn?.toIsbn10()?.let { isbn10 = it }
    }
    this@toProto.cover?.let { cover = it.toProto() }
}

internal fun Cover.toProto() = ProtoCover {
    key = this@toProto.key
    width = this@toProto.width
    height = this@toProto.height
    dominantColors = this@toProto.dominantColors
}

internal fun IsbnBatch.toProto() = ProtoBatch {
    id = this@toProto.id
    state = this@toProto.state.toProto()
    results = this@toProto.results.map { it.toProto() }
    cursor = this@toProto.cursor
    coversSettled = areCoversSettled
}

internal fun BatchSummary.toProto() = IsbnBatchSummary {
    id = this@toProto.id
    state = this@toProto.state.toProto()
    startedAt = this@toProto.startedAt.toTimestamp()
    resultCount = this@toProto.resultCount
    pendingCount = this@toProto.pendingCount
    coversSettled = areCoversSettled
}

private fun BatchState.toProto(): IsbnBatchState = when (this) {
    BatchState.RUNNING -> IsbnBatchState.RUNNING
    BatchState.FINISHED -> IsbnBatchState.FINISHED
    BatchState.CANCELED -> IsbnBatchState.CANCELED
}

private fun BatchResult.toProto() = IsbnBatchResult {
    isbn13 = this@toProto.isbn13
    state = when (this@toProto.state) {
        BatchResultState.PENDING -> IsbnBatchResultState.PENDING
        BatchResultState.FOUND -> IsbnBatchResultState.FOUND
        BatchResultState.NOT_FOUND -> IsbnBatchResultState.NOT_FOUND
        BatchResultState.UNAVAILABLE -> IsbnBatchResultState.UNAVAILABLE
        BatchResultState.CANCELED -> IsbnBatchResultState.CANCELED
    }
    this@toProto.edition?.let { edition = it.toProto() }
}

internal fun Candidate.toProto() = EditionCandidate {
    source = this@toProto.source.toProto()
    sourceKey = this@toProto.sourceKey
    title = this@toProto.title
    authors = this@toProto.authors
    this@toProto.publishYear?.let { publishYear = it }
    this@toProto.isbn13?.let { isbn13 = it }
    this@toProto.publisher?.let { publisher = it }
}

// The generated property of an absent `optional` field has the default value, not null.

internal fun ProtoManualEdition.toDomain() = ManualEdition(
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
    isbn13 = isbn13.takeIf { presence.hasIsbn13 },
)

internal fun ProtoManualEdition.coverKeyOrNull(): String? = coverKey.takeIf { presence.hasCoverKey }

internal fun ProtoCoverSize.toDomain(): CoverSize = when (this) {
    ProtoCoverSize.SMALL -> CoverSize.SMALL
    ProtoCoverSize.MEDIUM -> CoverSize.MEDIUM
    ProtoCoverSize.LARGE, ProtoCoverSize.UNSPECIFIED, is ProtoCoverSize.UNRECOGNIZED -> CoverSize.LARGE
}

private fun EditionSource.toProto(): ProtoSource = when (this) {
    EditionSource.OPEN_LIBRARY -> ProtoSource.OPEN_LIBRARY
    EditionSource.GOOGLE_BOOKS -> ProtoSource.GOOGLE_BOOKS
    EditionSource.MANUAL -> ProtoSource.MANUAL
}

/** Returns `null` for a source that this version doesn't know. */
internal fun ProtoSource.toDomain(): EditionSource? = when (this) {
    ProtoSource.OPEN_LIBRARY -> EditionSource.OPEN_LIBRARY
    ProtoSource.GOOGLE_BOOKS -> EditionSource.GOOGLE_BOOKS
    ProtoSource.MANUAL -> EditionSource.MANUAL
    ProtoSource.UNSPECIFIED, is ProtoSource.UNRECOGNIZED -> null
}
