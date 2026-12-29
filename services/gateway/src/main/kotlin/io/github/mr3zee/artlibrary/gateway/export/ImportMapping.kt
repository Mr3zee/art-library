package io.github.mr3zee.artlibrary.gateway.export

import com.google.protobuf.kotlin.toInstant
import io.github.mr3zee.artlibrary.api.export.ArchiveImportMark
import io.github.mr3zee.artlibrary.api.export.ArchiveImportPlace
import io.github.mr3zee.artlibrary.api.export.ArchiveImportResult
import io.github.mr3zee.artlibrary.api.export.ArchiveImportRun
import io.github.mr3zee.artlibrary.api.export.ArchiveImportSource
import io.github.mr3zee.artlibrary.api.export.ArchiveImportState
import io.github.mr3zee.artlibrary.api.export.ArchiveImportedBook
import io.github.mr3zee.artlibrary.api.export.ArchiveImportedFacts
import io.github.mr3zee.artlibrary.api.export.ArchiveImportedRead
import io.github.mr3zee.artlibrary.api.export.ArchiveOpinion
import io.github.mr3zee.artlibrary.api.export.ArchiveOriginalValues
import io.github.mr3zee.artlibrary.api.export.ArchiveRowProblem
import io.github.mr3zee.artlibrary.api.export.ArchiveSkippedRow
import io.github.mr3zee.artlibrary.api.export.ArchiveSourceShelf
import io.github.mr3zee.artlibrary.gateway.library.toApi
import io.github.mr3zee.artlibrary.sync.v1.BookFacts as ProtoBookFacts
import io.github.mr3zee.artlibrary.sync.v1.EntryState as ProtoEntryState
import io.github.mr3zee.artlibrary.sync.v1.FactMark as ProtoFactMark
import io.github.mr3zee.artlibrary.sync.v1.ImportEntry as ProtoImportEntry
import io.github.mr3zee.artlibrary.sync.v1.ImportedRead as ProtoImportedRead
import io.github.mr3zee.artlibrary.sync.v1.ImportRun as ProtoImportRun
import io.github.mr3zee.artlibrary.sync.v1.RowProblem as ProtoRowProblem
import io.github.mr3zee.artlibrary.sync.v1.RunResult as ProtoRunResult
import io.github.mr3zee.artlibrary.sync.v1.SourceKind as ProtoSourceKind
import io.github.mr3zee.artlibrary.sync.v1.SuggestedPlace as ProtoSuggestedPlace
import io.github.mr3zee.artlibrary.sync.v1.presence

internal fun ProtoImportRun.toArchive() = ArchiveImportRun(
    source = source.toArchive(),
    startedAt = startedAt.toInstant(),
    endedAt = endedAt.toInstant(),
    result = result.toArchive(),
    new = new,
    changed = changed,
    equal = equal,
    skippedRows = skipped.map { ArchiveSkippedRow(it.number, it.problem.toArchive()) },
    encodingIsAGuess = isEncodingGuess,
)

internal fun ProtoImportEntry.toArchive() = ArchiveImportedBook(
    source = source.toArchive(),
    key = sourceKey,
    state = state.toArchive(),
    facts = facts.toArchive(),
    newFacts = if (presence.hasNewFacts) newFacts.toArchive() else null,
)

private fun ProtoBookFacts.toArchive() = ArchiveImportedFacts(
    title = title,
    authors = authors,
    publisher = if (presence.hasPublisher) publisher else null,
    pages = if (presence.hasPages) pages else null,
    year = if (presence.hasYear) year else null,
    originalYear = if (presence.hasOriginalYear) originalYear else null,
    binding = if (presence.hasBinding) binding else null,
    isbn13 = if (presence.hasIsbn) isbn else null,
    place = place.toArchive(),
    status = if (presence.hasStatus) status.toApi() else null,
    unknownStatus = if (presence.hasStatusGroup) statusGroup else null,
    format = if (presence.hasFormat) format.toApi() else null,
    shelves = shelves.map { ArchiveSourceShelf(it.name, if (it.presence.hasPosition) it.position else null) },
    reads = reads.map { it.toArchive() },
    opinion = opinion(),
    privateNotes = if (presence.hasPrivateNotes) privateNotes else null,
    readCount = if (presence.hasReadCount) readCount else null,
    marks = marks.map { it.toArchive() },
    original = original.run { ArchiveOriginalValues(isbn10, isbn13, stars, dateRead, exclusiveShelf) },
)

private fun ProtoBookFacts.opinion(): ArchiveOpinion? {
    val rating = if (presence.hasOpinionRatingQuarters) opinionRatingQuarters else null
    val review = if (presence.hasOpinionReview) opinionReview else null
    return if (rating == null && review == null) null else ArchiveOpinion(rating, review)
}

private fun ProtoImportedRead.toArchive() = ArchiveImportedRead(
    date = if (presence.hasDate) date else null,
    ratingQuarters = if (presence.hasRatingQuarters) ratingQuarters else null,
    review = if (presence.hasReview) review else null,
)

private fun ProtoSourceKind.toArchive(): ArchiveImportSource = when (this) {
    ProtoSourceKind.GOODREADS -> ArchiveImportSource.GOODREADS
    ProtoSourceKind.UNSPECIFIED, is ProtoSourceKind.UNRECOGNIZED -> error("The service of the imports returned the value $this.")
}

private fun ProtoRunResult.toArchive(): ArchiveImportResult = when (this) {
    ProtoRunResult.COMPLETE -> ArchiveImportResult.COMPLETE
    ProtoRunResult.SAME_FILE -> ArchiveImportResult.SAME_FILE
    ProtoRunResult.UNSPECIFIED, is ProtoRunResult.UNRECOGNIZED -> error("The service of the imports returned the value $this.")
}

private fun ProtoRowProblem.toArchive(): ArchiveRowProblem = when (this) {
    ProtoRowProblem.OPEN_QUOTE -> ArchiveRowProblem.OPEN_QUOTE
    ProtoRowProblem.FIELD_TOO_LONG -> ArchiveRowProblem.FIELD_TOO_LONG
    ProtoRowProblem.WRONG_COLUMN_COUNT -> ArchiveRowProblem.WRONG_COLUMN_COUNT
    ProtoRowProblem.NO_ID -> ArchiveRowProblem.NO_ID
    ProtoRowProblem.ID_TWICE -> ArchiveRowProblem.ID_TWICE
    ProtoRowProblem.UNSPECIFIED, is ProtoRowProblem.UNRECOGNIZED -> error("The service of the imports returned the value $this.")
}

private fun ProtoEntryState.toArchive(): ArchiveImportState = when (this) {
    ProtoEntryState.MATCHING -> ArchiveImportState.MATCHING
    ProtoEntryState.IN_CRATE -> ArchiveImportState.IN_CRATE
    ProtoEntryState.PLACED -> ArchiveImportState.PLACED
    ProtoEntryState.LEFT_OUT -> ArchiveImportState.LEFT_OUT
    ProtoEntryState.REMOVED_HERE -> ArchiveImportState.REMOVED_HERE
    ProtoEntryState.UNSPECIFIED, is ProtoEntryState.UNRECOGNIZED -> error("The service of the imports returned the value $this.")
}

private fun ProtoSuggestedPlace.toArchive(): ArchiveImportPlace = when (this) {
    ProtoSuggestedPlace.CART -> ArchiveImportPlace.CART
    ProtoSuggestedPlace.SHELF -> ArchiveImportPlace.SHELF
    ProtoSuggestedPlace.UNSPECIFIED, is ProtoSuggestedPlace.UNRECOGNIZED -> error("The service of the imports returned the value $this.")
}

private fun ProtoFactMark.toArchive(): ArchiveImportMark = when (this) {
    ProtoFactMark.WRONG_ISBN -> ArchiveImportMark.WRONG_ISBN
    ProtoFactMark.WRONG_RATING -> ArchiveImportMark.WRONG_RATING
    ProtoFactMark.WRONG_DATE -> ArchiveImportMark.WRONG_DATE
    ProtoFactMark.JANUARY_1 -> ArchiveImportMark.JANUARY_1
    ProtoFactMark.MORE_READS -> ArchiveImportMark.MORE_READS
    ProtoFactMark.REVIEW_TOO_LONG -> ArchiveImportMark.REVIEW_TOO_LONG
    ProtoFactMark.PRIVATE_NOTES_TOO_LONG -> ArchiveImportMark.PRIVATE_NOTES_TOO_LONG
    ProtoFactMark.WAITS_FOR_A_SHELF -> ArchiveImportMark.WAITS_FOR_A_SHELF
    ProtoFactMark.UNSPECIFIED, is ProtoFactMark.UNRECOGNIZED -> error("The service of the imports returned the value $this.")
}
