package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.MessageProblem
import io.github.mr3zee.artlibrary.client.library.BookFace
import io.github.mr3zee.artlibrary.client.library.BookcaseShape
import io.github.mr3zee.artlibrary.client.library.NotesInput
import io.github.mr3zee.artlibrary.client.library.ReadDraft
import io.github.mr3zee.artlibrary.client.library.ReadInput
import io.github.mr3zee.artlibrary.client.library.ReadKey
import io.github.mr3zee.artlibrary.client.library.StatusInput
import io.github.mr3zee.artlibrary.client.library.bookFace
import io.github.mr3zee.artlibrary.client.library.hasStatusLimit
import io.github.mr3zee.artlibrary.client.library.isUnsaved
import io.github.mr3zee.artlibrary.client.library.opinionOf
import io.github.mr3zee.artlibrary.client.library.parsePlayTime
import io.github.mr3zee.artlibrary.client.library.playTimeText
import io.github.mr3zee.artlibrary.client.library.privateNotesOf
import io.github.mr3zee.artlibrary.client.library.rating
import io.github.mr3zee.artlibrary.client.library.readsOf
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.ExperienceLimits
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.ValidationError
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.builtInStatusesOf
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.parseTypedDate
import io.github.mr3zee.artlibrary.domain.shelfRating
import io.github.mr3zee.artlibrary.domain.validateCustomStatusName
import io.github.mr3zee.artlibrary.domain.validatePrivateNotes
import io.github.mr3zee.artlibrary.domain.validateReview
import io.github.mr3zee.artlibrary.domain.valueOrNull

/**
 * The film, the series, or the game that the user took out of the room.
 *
 * @property item `null` when nothing is open
 * @property card the open card. A series also has a card for each season.
 * @property parts what only this kind has, or `null` when nothing is open
 * @property canTryAgain [OpenItemViewModel.tryAgain] can do the failed action again
 * @property whyClosed the reason why the open item closed without an action of this user, until the next item or [OpenItemViewModel.dismissProblem].
 *   It says more than a [problem] of the same moment.
 */
data class OpenItemState<out Parts : Any>(
    val item: OpenItem? = null,
    val card: ItemCard? = null,
    val statuses: ItemStatuses = ItemStatuses(),
    val parts: Parts? = null,
    val problem: MessageProblem? = null,
    val canTryAgain: Boolean = false,
    val whyClosed: Message? = null,
)

/**
 * @property face the item as it is on its board, with all lines and the status
 * @property record the title, the people, and the other facts. `null` when the catalog doesn't have the record.
 * @property rating the last rating of the complete work, or the rating of its line without an end. The lines of the seasons don't count.
 * @property shelfOnlyReason why the lines and the status can't change now, or `null`. The item is on the wishlist cart then.
 * @property isHidden no friend sees the item
 */
data class OpenItem(
    val itemId: String,
    val face: BookFace,
    val record: MediaRecord?,
    val rating: Rating?,
    val isHidden: Boolean,
    val shelfOnlyReason: Message?,
)

/**
 * @property notFinished the title of the line without an end
 * @property finishToday the action [OpenItemViewModel.finishToday]
 */
data class CardWords(val notFinished: Message, val finishToday: Message)

/**
 * One library card.
 *
 * @property season the season of the card, or `null` for the card of the item
 * @property lines from the newest date to the oldest. A line that isn't saved yet is there already.
 * @property opinion the rating and the review of something that the user didn't finish
 * @property crossedOut the crossed-out lines in the order of the card, then the crossed-out opinions
 * @property rubbingId the crossed-out line that the next [OpenItemViewModel.rubOut] deletes, or `null`
 * @property offersOpinion the card has no line, so the line without an end makes sense
 * @property offersFinish the card offers [OpenItemViewModel.finishToday]
 */
data class ItemCard(
    val season: Int?,
    val words: CardWords,
    val lines: List<CardLine>,
    val opinion: Opinion?,
    val privateNotes: String?,
    val crossedOut: List<CrossedOutCardLine>,
    val crossedOutNotes: List<CrossedOutLine>,
    val rubbingId: String?,
    val entry: LineDraft?,
    val notesDraft: NoteDraft?,
    val offersOpinion: Boolean,
    val offersFinish: Boolean,
)

/** @property isSaved false: the line is on its way to the server, and the user can't change it yet */
data class CardLine(val line: Experience, val facts: LineFacts, val isSaved: Boolean)

data class CrossedOutCardLine(val line: CrossedOutLine, val facts: LineFacts)

/** The facts of a line in words. Each kind has only its own ones, and a line can have none. */
data class LineFacts(val venue: Message?, val extent: Message?, val time: Message?)

/**
 * A line that the user writes.
 *
 * @property lineId the line that it replaces, or `null` for a new line and for the opinion
 * @property understoodDate the date in words, or `null` while the text is blank or isn't a date
 * @property dateProblem `null` until the user leaves the field or tries to save
 * @property reviewRemaining the number of characters that are left, or `null` when there are many. Negative for a text that is too long.
 * @property time the hours of a play as the user writes them
 */
data class LineDraft(
    val isOpinion: Boolean,
    val lineId: String?,
    val date: String,
    val understoodDate: String?,
    val dateProblem: Message?,
    val rating: Rating?,
    val review: String,
    val reviewRemaining: Int?,
    val reviewProblem: Message?,
    val venue: Venue?,
    val extent: PlayExtent?,
    val time: String,
    val timeProblem: Message?,
    val isSaving: Boolean,
)

/** @property remaining see [LineDraft.reviewRemaining] */
data class NoteDraft(val text: String, val remaining: Int?, val problem: Message?, val isSaving: Boolean)

/**
 * @property options the statuses of this kind, then the ones of the user
 * @property limitReason the reason why the user can't make another status, or `null`
 * @property draft the status that the user makes or changes, or `null`
 */
data class ItemStatuses(
    val options: List<ItemStatusOption> = emptyList(),
    val limitReason: Message? = null,
    val draft: ItemStatusDraft? = null,
)

/**
 * @property name the name of a built-in status, or `null` for a status of the user, which has [ownName]
 * @property color `null` for a built-in status: the design has its color
 * @property itemCount the number of items in the room with this status
 */
data class ItemStatusOption(
    val status: StatusRef,
    val name: Message?,
    val ownName: String?,
    val color: RgbColor?,
    val isSelected: Boolean,
    val itemCount: Int,
)

/** @property nameProblem `null` until the user tries to save, except for a name that is too long */
data class ItemStatusDraft(
    val statusId: String?,
    val name: String,
    val color: String,
    val nameProblem: Message?,
    val colorProblem: Message?,
    val isSaving: Boolean,
)

internal fun Library.openItem(item: LibraryItem) = OpenItem(
    face = bookFace(item, BookcaseShape()),
    itemId = item.id,
    record = records.find { it.id == item.recordId },
    rating = item.workRating,
    isHidden = item.hidden,
    shelfOnlyReason = if (item.place == ItemPlace.Cart) shelfFirst(item.kind) else null,
)

/** The rating of the complete work. A season has its own rating. */
internal val LibraryItem.workRating: Rating? get() = shelfRating(readsOf(season = null).map { it.rating }, opinion?.rating)

internal fun LibraryItem.card(
    season: Int?,
    rubbingId: String?,
    entry: LineDraft?,
    notesDraft: NoteDraft?,
    offersFinish: Boolean,
): ItemCard {
    val lines = readsOf(season)
    val (notes, others) = crossedOut.filter { it.season == season }.partition { it.kind == CrossedOutKind.NOTES }
    val opinion = opinionOf(season)
    return ItemCard(
        season = season,
        words = wordsOf(kind),
        lines = lines.map { CardLine(it, factsOf(it.venue, it.extent, it.minutes), isSaved = !isUnsaved(it.id)) },
        opinion = opinion,
        privateNotes = privateNotesOf(season),
        crossedOut = others.map { CrossedOutCardLine(it, factsOf(it.venue, it.extent, it.minutes)) },
        crossedOutNotes = notes,
        rubbingId = rubbingId,
        entry = entry,
        notesDraft = notesDraft,
        offersOpinion = place != ItemPlace.Cart && lines.isEmpty() && opinion == null,
        offersFinish = place != ItemPlace.Cart && offersFinish,
    )
}

private fun factsOf(venue: Venue?, extent: PlayExtent?, minutes: Int?) =
    LineFacts(venue?.let(::nameOf), extent?.let(::nameOf), minutes?.let { playTimeText(it.toLong()) })

internal fun ReadInput.toLineDraft(key: ReadKey, isSaving: Boolean, order: DateOrder, write: (PartialDate) -> String): LineDraft {
    val parsedDate = optionalText(date)?.let { parseTypedDate(it, order) }
    val parsedTime = optionalText(time)?.let(::parsePlayTime)
    return LineDraft(
        isOpinion = key.isOpinion,
        lineId = key.readId,
        date = date,
        understoodDate = parsedDate?.valueOrNull()?.let(write),
        dateProblem = if (showsDateProblem && parsedDate is Validation.Invalid) ClientMessages.itemWrongDate() else null,
        rating = rating,
        review = review,
        reviewRemaining = remaining(review, LibraryLimits.REVIEW_MAX_LENGTH),
        reviewProblem = (validateReview(review) as? Validation.Invalid)?.let { textProblem(it.error) },
        venue = venue,
        extent = extent,
        time = time,
        timeProblem = if (showsDateProblem) (parsedTime as? Validation.Invalid)?.let { timeProblem(it.error) } else null,
        isSaving = isSaving,
    )
}

internal fun timeProblem(error: ValidationError): Message =
    if (error == ValidationError.OUT_OF_RANGE) ClientMessages.gameTimeLimit(ExperienceLimits.MINUTES.last / 60) else ClientMessages.gameWrongTime()

internal fun NotesInput.toNoteDraft(isSaving: Boolean) = NoteDraft(
    text = text,
    remaining = remaining(text, LibraryLimits.PRIVATE_NOTES_MAX_LENGTH),
    problem = (validatePrivateNotes(text) as? Validation.Invalid)?.let { textProblem(it.error) },
    isSaving = isSaving,
)

private fun remaining(text: String, max: Int): Int? = (max - text.trim().length).takeIf { it <= ReadDraft.REMAINING_FROM }

internal fun Library.statusesOf(item: LibraryItem, input: StatusInput?): ItemStatuses {
    val counts = items.groupingBy { it.status }.eachCount()
    fun option(status: StatusRef, name: Message?, ownName: String?, color: RgbColor?) =
        ItemStatusOption(status, name, ownName, color, isSelected = item.status == status, itemCount = counts[status] ?: 0)
    return ItemStatuses(
        options = builtInStatusesOf(item.kind).map { option(StatusRef.BuiltIn(it), nameOf(item.kind, it), ownName = null, color = null) } +
            customStatuses.map { option(StatusRef.Custom(it.id), name = null, it.name, RgbColor.parse(it.color).valueOrNull()) },
        limitReason = if (hasStatusLimit()) ClientMessages.itemStatusLimit(LibraryLimits.MAX_CUSTOM_STATUSES) else null,
        draft = input?.toItemDraft(),
    )
}

private fun StatusInput.toItemDraft(): ItemStatusDraft {
    val error = (validateCustomStatusName(name) as? Validation.Invalid)?.error
    return ItemStatusDraft(
        statusId = statusId,
        name = name,
        color = color,
        nameProblem = when {
            error == ValidationError.TOO_LONG -> ClientMessages.itemTextTooLong(LibraryLimits.CUSTOM_STATUS_NAME_MAX_LENGTH)
            error == null || !showsProblems -> null
            error == ValidationError.TOO_SHORT -> ClientMessages.itemStatusNameEmpty()
            else -> ClientMessages.itemTextWrongCharacter()
        },
        colorProblem = if (showsProblems && RgbColor.parse(color) is Validation.Invalid) ClientMessages.itemStatusColor() else null,
        isSaving = isSaving,
    )
}
