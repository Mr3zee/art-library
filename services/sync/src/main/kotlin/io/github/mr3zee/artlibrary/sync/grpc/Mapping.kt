package io.github.mr3zee.artlibrary.sync.grpc

import com.google.protobuf.kotlin.toTimestamp
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.BookFormat as ProtoBookFormat
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus as ProtoBuiltInStatus
import io.github.mr3zee.artlibrary.sync.BookFacts
import io.github.mr3zee.artlibrary.sync.EntryChange
import io.github.mr3zee.artlibrary.sync.EntryState
import io.github.mr3zee.artlibrary.sync.FactMark
import io.github.mr3zee.artlibrary.sync.ImportEntry
import io.github.mr3zee.artlibrary.sync.ImportRun
import io.github.mr3zee.artlibrary.sync.ImportedRead
import io.github.mr3zee.artlibrary.sync.OriginalValues
import io.github.mr3zee.artlibrary.sync.RunResult
import io.github.mr3zee.artlibrary.sync.SourceKind
import io.github.mr3zee.artlibrary.sync.SourceShelf
import io.github.mr3zee.artlibrary.sync.SuggestedPlace
import io.github.mr3zee.artlibrary.sync.file.FileProblem
import io.github.mr3zee.artlibrary.sync.file.RowProblem
import io.github.mr3zee.artlibrary.sync.file.SkippedRow
import io.github.mr3zee.artlibrary.sync.v1.BookFacts as ProtoBookFacts
import io.github.mr3zee.artlibrary.sync.v1.EntryChange as ProtoEntryChange
import io.github.mr3zee.artlibrary.sync.v1.EntryState as ProtoEntryState
import io.github.mr3zee.artlibrary.sync.v1.FactMark as ProtoFactMark
import io.github.mr3zee.artlibrary.sync.v1.FileProblem as ProtoFileProblem
import io.github.mr3zee.artlibrary.sync.v1.ImportEntry as ProtoImportEntry
import io.github.mr3zee.artlibrary.sync.v1.ImportRun as ProtoImportRun
import io.github.mr3zee.artlibrary.sync.v1.ImportedRead as ProtoImportedRead
import io.github.mr3zee.artlibrary.sync.v1.OriginalValues as ProtoOriginalValues
import io.github.mr3zee.artlibrary.sync.v1.RowProblem as ProtoRowProblem
import io.github.mr3zee.artlibrary.sync.v1.RunResult as ProtoRunResult
import io.github.mr3zee.artlibrary.sync.v1.SkippedRow as ProtoSkippedRow
import io.github.mr3zee.artlibrary.sync.v1.SourceKind as ProtoSourceKind
import io.github.mr3zee.artlibrary.sync.v1.SourceShelf as ProtoSourceShelf
import io.github.mr3zee.artlibrary.sync.v1.SuggestedPlace as ProtoSuggestedPlace
import io.github.mr3zee.artlibrary.sync.v1.invoke
import kotlin.uuid.Uuid
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

// Requests.

/** A text that isn't a UUID is an unknown ID. */
internal fun parseId(text: String, message: String): Uuid = Uuid.parseHexDashOrNull(text) ?: throw GrpcStatusCode.NOT_FOUND.asException(message)

internal fun ProtoSourceKind.toCore(): SourceKind = when (this) {
    ProtoSourceKind.GOODREADS -> SourceKind.GOODREADS
    ProtoSourceKind.UNSPECIFIED, is ProtoSourceKind.UNRECOGNIZED -> throw GrpcStatusCode.INVALID_ARGUMENT.asException("The source is unknown.")
}

// Answers.

internal fun FileProblem.toProto(): ProtoFileProblem = when (this) {
    FileProblem.TOO_LARGE -> ProtoFileProblem.TOO_LARGE
    FileProblem.NOT_TEXT -> ProtoFileProblem.NOT_TEXT
    FileProblem.OTHER_FORMAT -> ProtoFileProblem.OTHER_FORMAT
}

internal fun ImportRun.toProto(kind: SourceKind): ProtoImportRun {
    val core = this
    return ProtoImportRun {
        id = core.id.toString()
        source = kind.toProto()
        startedAt = core.startedAt.toTimestamp()
        endedAt = core.endedAt.toTimestamp()
        result = when (core.result) {
            RunResult.COMPLETE -> ProtoRunResult.COMPLETE
            RunResult.SAME_FILE -> ProtoRunResult.SAME_FILE
        }
        new = core.count(EntryChange.NEW)
        changed = core.count(EntryChange.CHANGED)
        equal = core.count(EntryChange.EQUAL)
        skipped = core.skipped.map { it.toProto() }
        isEncodingGuess = core.isEncodingGuess
    }
}

internal fun EntryChange.toProto(): ProtoEntryChange = when (this) {
    EntryChange.NEW -> ProtoEntryChange.NEW
    EntryChange.CHANGED -> ProtoEntryChange.CHANGED
    EntryChange.EQUAL -> ProtoEntryChange.EQUAL
}

internal fun ImportEntry.toProto(kind: SourceKind): ProtoImportEntry {
    val core = this
    return ProtoImportEntry {
        id = core.id.toString()
        source = kind.toProto()
        sourceKey = core.sourceId
        state = core.state.toProto()
        facts = core.facts.toProto()
        core.newFacts?.let { newFacts = it.toProto() }
        core.load?.deliveryId?.let { deliveryId = it.toString() }
        core.load?.lineId?.let { lineId = it.toString() }
    }
}

private fun SourceKind.toProto(): ProtoSourceKind = when (this) {
    SourceKind.GOODREADS -> ProtoSourceKind.GOODREADS
}

private fun SkippedRow.toProto(): ProtoSkippedRow {
    val core = this
    return ProtoSkippedRow {
        number = core.number
        problem = when (core.problem) {
            RowProblem.OPEN_QUOTE -> ProtoRowProblem.OPEN_QUOTE
            RowProblem.FIELD_TOO_LONG -> ProtoRowProblem.FIELD_TOO_LONG
            RowProblem.WRONG_COLUMN_COUNT -> ProtoRowProblem.WRONG_COLUMN_COUNT
            RowProblem.NO_ID -> ProtoRowProblem.NO_ID
            RowProblem.ID_TWICE -> ProtoRowProblem.ID_TWICE
        }
    }
}

private fun EntryState.toProto(): ProtoEntryState = when (this) {
    EntryState.MATCHING -> ProtoEntryState.MATCHING
    EntryState.IN_CRATE -> ProtoEntryState.IN_CRATE
    EntryState.PLACED -> ProtoEntryState.PLACED
    EntryState.LEFT_OUT -> ProtoEntryState.LEFT_OUT
    EntryState.REMOVED_HERE -> ProtoEntryState.REMOVED_HERE
}

private fun BookFacts.toProto(): ProtoBookFacts {
    val core = this
    return ProtoBookFacts {
        title = core.details.title
        authors = core.details.authors
        core.details.publisher?.let { publisher = it }
        core.details.pages?.let { pages = it }
        core.details.year?.let { year = it }
        core.details.originalYear?.let { originalYear = it }
        core.details.binding?.let { binding = it }
        core.isbn?.let { isbn = it.value }
        place = when (core.place) {
            SuggestedPlace.CART -> ProtoSuggestedPlace.CART
            SuggestedPlace.SHELF -> ProtoSuggestedPlace.SHELF
        }
        core.status?.let { status = it.toProto() }
        core.statusGroup?.let { statusGroup = it }
        core.format?.let { format = it.toProto() }
        shelves = core.shelves.map { it.toProto() }
        reads = core.reads.map { it.toProto() }
        core.opinion?.rating?.let { opinionRatingQuarters = it.quarters }
        core.opinion?.review?.let { opinionReview = it }
        core.privateNotes?.let { privateNotes = it }
        core.readCount?.let { readCount = it }
        marks = core.marks.sorted().map { it.toProto() }
        original = core.original.toProto()
    }
}

private fun BuiltInStatus.toProto(): ProtoBuiltInStatus = when (this) {
    BuiltInStatus.NOT_STARTED -> ProtoBuiltInStatus.NOT_STARTED
    BuiltInStatus.IN_PROGRESS -> ProtoBuiltInStatus.IN_PROGRESS
    BuiltInStatus.FINISHED -> ProtoBuiltInStatus.FINISHED
    BuiltInStatus.POSTPONED -> ProtoBuiltInStatus.POSTPONED
    BuiltInStatus.DROPPED -> ProtoBuiltInStatus.DROPPED
    BuiltInStatus.WAITING -> ProtoBuiltInStatus.WAITING
    BuiltInStatus.ENDLESS -> ProtoBuiltInStatus.ENDLESS
}

private fun BookFormat.toProto(): ProtoBookFormat = when (this) {
    BookFormat.PAPER -> ProtoBookFormat.PAPER
    BookFormat.EBOOK -> ProtoBookFormat.EBOOK
    BookFormat.AUDIOBOOK -> ProtoBookFormat.AUDIOBOOK
}

private fun SourceShelf.toProto(): ProtoSourceShelf {
    val core = this
    return ProtoSourceShelf {
        name = core.name
        core.position?.let { position = it }
    }
}

private fun ImportedRead.toProto(): ProtoImportedRead {
    val core = this
    return ProtoImportedRead {
        core.date?.let { date = it.toString() }
        core.rating?.let { ratingQuarters = it.quarters }
        core.review?.let { review = it }
    }
}

private fun FactMark.toProto(): ProtoFactMark = when (this) {
    FactMark.WRONG_ISBN -> ProtoFactMark.WRONG_ISBN
    FactMark.WRONG_RATING -> ProtoFactMark.WRONG_RATING
    FactMark.WRONG_DATE -> ProtoFactMark.WRONG_DATE
    FactMark.JANUARY_1 -> ProtoFactMark.JANUARY_1
    FactMark.MORE_READS -> ProtoFactMark.MORE_READS
    FactMark.REVIEW_TOO_LONG -> ProtoFactMark.REVIEW_TOO_LONG
    FactMark.PRIVATE_NOTES_TOO_LONG -> ProtoFactMark.PRIVATE_NOTES_TOO_LONG
    FactMark.WAITS_FOR_A_SHELF -> ProtoFactMark.WAITS_FOR_A_SHELF
}

private fun OriginalValues.toProto(): ProtoOriginalValues {
    val core = this
    return ProtoOriginalValues {
        isbn10 = core.isbn10
        isbn13 = core.isbn13
        stars = core.stars
        dateRead = core.dateRead
        exclusiveShelf = core.exclusiveShelf
    }
}
