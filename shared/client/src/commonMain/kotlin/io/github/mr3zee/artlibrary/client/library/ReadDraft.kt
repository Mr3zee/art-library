package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.client.Attempt
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.toMessage
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.parseTypedDate
import io.github.mr3zee.artlibrary.domain.validateReview
import io.github.mr3zee.artlibrary.domain.valueOrNull

/**
 * The line of a read or of the opinion.
 *
 * @property readId `null` for a new line and for the opinion
 * @property removedReadId the read that another device removed while the user changed it. The text is a new line then.
 * @property season the season of the card, or `null` for the card of the item
 */
internal data class ReadKey(
    val itemId: String,
    val readId: String?,
    val removedReadId: String? = null,
    val isOpinion: Boolean = false,
    val season: Int? = null,
)

/** @property opinion the opinion that the user saw, or `null` for none */
internal data class EndedOpinion(val opinion: Opinion?)

/**
 * @property date the text of the user. A blank text is a read without a date. Always blank for an opinion.
 * @property startDate the date that the app wrote in a new line, or `null`. Blank for a new opinion.
 * @property showsDateProblem the user left the date field or tried to save
 * @property attempt the last try to save a new line when its result is unknown
 * @property start the saved values at the start of the change, or `null` for a new line
 * @property unconfirmed the values of the last try to save a change when its result is unknown
 * @property time the hours of a play as the user writes them. Blank for the other kinds.
 * @property ended only for a new line: the opinion that becomes this line, see [LibraryApi.finishOpinion]
 */
internal data class ReadInput(
    val date: String = "",
    val startDate: String? = null,
    val rating: Rating? = null,
    val review: String = "",
    val showsDateProblem: Boolean = false,
    val attempt: Attempt<ReadRequest>? = null,
    val start: ReadRequest? = null,
    val unconfirmed: ReadRequest? = null,
    val venue: Venue? = null,
    val extent: PlayExtent? = null,
    val time: String = "",
    val ended: EndedOpinion? = null,
) {
    /** @param write the text of a date in the region of the user */
    constructor(read: Experience, write: (PartialDate) -> String) : this(
        date = read.partialDate?.let(write) ?: read.date.orEmpty(),
        rating = read.rating,
        review = read.review.orEmpty(),
        start = read.toRequest(),
        venue = read.venue,
        extent = read.extent,
        time = read.minutes?.let(::writePlayTime).orEmpty(),
    )

    constructor(opinion: Opinion) : this(rating = opinion.rating, review = opinion.review.orEmpty(), start = opinion.toRequest())

    /** The user wrote nothing in the new line. It has only the date that it started with. */
    val isUntouched: Boolean
        get() = startDate != null && date == startDate && rating == null && review.isBlank() && attempt == null && venue == null && extent == null && time.isBlank()

    /** The form has only the saved values, or nothing. */
    val isUnchanged: Boolean get() = isUntouched || (start != null && start == ReadRequest(date = null, rating?.quarters, validateReview(review).valueOrNull()?.ifEmpty { null }))

    /** The values that the server compares with the [saved] ones. Other values stay as a crossed-out line, because this form never showed them. */
    fun shown(saved: ReadRequest?): ReadRequest? = if (saved != null && (saved == unconfirmed || saved == attempt?.request)) saved else start

    /** Returns `null` when a value isn't valid. */
    fun toRequest(order: DateOrder): ReadRequest? {
        val date = optionalText(date)?.let { parseTypedDate(it, order).valueOrNull() ?: return null }
        val review = validateReview(review).valueOrNull() ?: return null
        val minutes = optionalText(time)?.let { parsePlayTime(it).valueOrNull() ?: return null }
        return ReadRequest(date?.toString(), rating?.quarters, review.ifEmpty { null }, venue, extent, minutes)
    }
}

/**
 * A line of the library card that the user writes.
 *
 * @property isOpinion the line "Not finished": it has no date, and [readId] is `null`
 * @property readId the read that the line replaces, or `null` for a new read
 * @property date the text of the user
 * @property understoodDate the date in words, or `null` while the text is blank or isn't a date
 * @property dateProblem `null` until the user leaves the field or tries to save
 * @property reviewRemaining the number of characters that are left, or `null` when there are more than
 * [REMAINING_FROM]. A review that is too long has a negative number.
 * @property isSaving the line is on its way to the server, and the reads of the book already show it
 */
data class ReadDraft(
    val isOpinion: Boolean,
    val readId: String?,
    val date: String,
    val rating: Rating?,
    val review: String,
    val understoodDate: String?,
    val dateProblem: Message?,
    val reviewRemaining: Int?,
    val reviewProblem: Message?,
    val isSaving: Boolean,
) {
    companion object {
        const val REMAINING_FROM = 500
    }
}

internal fun ReadInput.toDraft(key: ReadKey, isSaving: Boolean, order: DateOrder, write: (PartialDate) -> String): ReadDraft {
    val parsedDate = optionalText(date)?.let { parseTypedDate(it, order) }
    val remaining = LibraryLimits.REVIEW_MAX_LENGTH - review.trim().length
    return ReadDraft(
        isOpinion = key.isOpinion,
        readId = key.readId,
        date = date,
        rating = rating,
        review = review,
        understoodDate = parsedDate?.valueOrNull()?.let(write),
        dateProblem = (parsedDate as? Validation.Invalid)?.toMessage()?.takeIf { showsDateProblem },
        reviewRemaining = remaining.takeIf { it <= ReadDraft.REMAINING_FROM },
        reviewProblem = (validateReview(review) as? Validation.Invalid)?.toMessage(),
        isSaving = isSaving,
    )
}
