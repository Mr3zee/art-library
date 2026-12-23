package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.BookRead
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.client.Attempt
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.parseTypedDate
import io.github.mr3zee.artlibrary.domain.toWords
import io.github.mr3zee.artlibrary.domain.validateReview
import io.github.mr3zee.artlibrary.domain.valueOrNull

/**
 * @property readId `null` for a new line
 * @property removedReadId the read that another device removed while the user changed it. The text is a new line then.
 */
internal data class ReadKey(val itemId: String, val readId: String?, val removedReadId: String? = null)

/**
 * @property showsDateProblem the user left the date field or tried to save
 * @property attempt the last try to save a new line when its result is unknown
 */
internal data class ReadInput(
    val date: String = "",
    val rating: Rating? = null,
    val review: String = "",
    val showsDateProblem: Boolean = false,
    val attempt: Attempt<ReadRequest>? = null,
) {
    constructor(read: BookRead) : this(
        date = PartialDate.parse(read.date).valueOrNull()?.toWords() ?: read.date,
        rating = read.rating,
        review = read.review.orEmpty(),
    )

    /** Returns `null` when a value isn't valid. */
    fun toRequest(): ReadRequest? {
        val date = parseTypedDate(date).valueOrNull() ?: return null
        val review = validateReview(review).valueOrNull() ?: return null
        return ReadRequest(date.toString(), rating?.quarters, review.ifEmpty { null })
    }
}

/**
 * A line of the library card that the user writes.
 *
 * @property readId the read that the line replaces, or `null` for a new read
 * @property date the text of the user
 * @property understoodDate the date in words, or `null` while the text isn't a date
 * @property dateProblem `null` until the user leaves the field or tries to save
 * @property reviewRemaining the number of characters that are left, or `null` when there are more than
 * [REMAINING_FROM]. A review that is too long has a negative number.
 * @property isSaving the line is on its way to the server, and the reads of the book already show it
 */
data class ReadDraft(
    val readId: String?,
    val date: String,
    val rating: Rating?,
    val review: String,
    val understoodDate: String?,
    val dateProblem: String?,
    val reviewRemaining: Int?,
    val reviewProblem: String?,
    val isSaving: Boolean,
) {
    companion object {
        const val REMAINING_FROM = 500
    }
}

internal fun ReadInput.toDraft(readId: String?, isSaving: Boolean): ReadDraft {
    val parsedDate = parseTypedDate(date)
    val remaining = LibraryLimits.REVIEW_MAX_LENGTH - review.trim().length
    return ReadDraft(
        readId = readId,
        date = date,
        rating = rating,
        review = review,
        understoodDate = parsedDate.valueOrNull()?.toWords(),
        dateProblem = (parsedDate as? Validation.Invalid)?.message?.takeIf { showsDateProblem },
        reviewRemaining = remaining.takeIf { it <= ReadDraft.REMAINING_FROM },
        reviewProblem = (validateReview(review) as? Validation.Invalid)?.message,
        isSaving = isSaving,
    )
}
