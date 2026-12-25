@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.items

import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.items.CardLine
import io.github.mr3zee.artlibrary.client.items.ItemCard
import io.github.mr3zee.artlibrary.client.items.ItemStatusDraft
import io.github.mr3zee.artlibrary.client.items.ItemStatusOption
import io.github.mr3zee.artlibrary.client.items.LineDraft
import io.github.mr3zee.artlibrary.client.items.LineFacts
import io.github.mr3zee.artlibrary.client.items.NoteDraft
import io.github.mr3zee.artlibrary.client.items.OpenItem
import io.github.mr3zee.artlibrary.client.items.OpenItemState
import io.github.mr3zee.artlibrary.client.items.code
import io.github.mr3zee.artlibrary.client.js.MessageProblemView
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.library.BookView
import io.github.mr3zee.artlibrary.client.js.library.OpinionView
import io.github.mr3zee.artlibrary.client.js.library.RatingView
import io.github.mr3zee.artlibrary.client.library.isUnsaved
import io.github.mr3zee.artlibrary.client.library.rating
import io.github.mr3zee.artlibrary.client.records.people
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.valueOrNull

/** What an open film, an open series, and an open game share. See `OpenItemState` in `shared/client`. */
@JsExport
abstract class OpenItemView internal constructor(state: OpenItemState<*>) {
    val item: ItemView? = state.item?.let(::ItemView)
    val card: ItemCardView? = state.card?.let(::ItemCardView)
    val statuses: Array<ItemStatusOptionView> = state.statuses.options.map(::ItemStatusOptionView).toTypedArray()
    val statusLimitReason: MessageView? = state.statuses.limitReason?.let(::MessageView)
    val statusDraft: ItemStatusDraftView? = state.statuses.draft?.let(::ItemStatusDraftView)
    val problem: MessageProblemView? = state.problem?.let(::MessageProblemView)
    val canTryAgain: Boolean = state.canTryAgain
    val whyClosed: MessageView? = state.whyClosed?.let(::MessageView)
}

/** See `OpenItem` in `shared/client`. */
@JsExport
class ItemView internal constructor(item: OpenItem) {
    val itemId: String = item.itemId
    val book: BookView = BookView(item.face)
    val record: RecordView? = item.record?.let(::RecordView)
    val rating: RatingView? = item.rating?.let(::RatingView)
    val isHidden: Boolean = item.isHidden
    val shelfOnlyReason: MessageView? = item.shelfOnlyReason?.let(::MessageView)
}

/**
 * The record of a film, a series, or a game.
 *
 * @property people the directors of a film, the creators of a series, or the developers of a game
 * @property publishers of a game. Empty for the other kinds.
 * @property runtimeMinutes the length of a film, or `null`
 * @property coverUrl the large picture. [smallCoverUrl] and [mediumCoverUrl] have the smaller ones. All three are `null` without a picture.
 * @property isManual the user wrote the record by hand, so `openCard` of the catalog can change it
 */
@JsExport
class RecordView internal constructor(record: MediaRecord) {
    val id: String = record.id
    val title: String = record.title
    val originalTitle: String? = record.originalTitle?.takeIf { it != record.title }
    val originalLanguage: String? = record.originalLanguage
    val year: Int? = record.year
    val people: Array<String> = record.people.toTypedArray()
    val publishers: Array<String> = (record.details as? RecordDetails.Game)?.publishers.orEmpty().toTypedArray()
    val runtimeMinutes: Int? = (record.details as? RecordDetails.Film)?.runtimeMinutes
    val coverUrl: String? = record.cover?.coverUrl
    val smallCoverUrl: String? = record.cover?.smallUrl
    val mediumCoverUrl: String? = record.cover?.mediumUrl
    val isManual: Boolean = record.manual
}

/**
 * See `ItemCard` in `shared/client`.
 *
 * @property season the season of the card, 0 for the specials, or `null` for the card of the item
 * @property notFinishedTitle the title of the line without an end
 * @property finishTodayLabel the name of the action `finishToday`
 */
@JsExport
class ItemCardView internal constructor(card: ItemCard) {
    val season: Int? = card.season
    val notFinishedTitle: MessageView = MessageView(card.words.notFinished)
    val finishTodayLabel: MessageView = MessageView(card.words.finishToday)
    val lines: Array<ItemLineView> = card.lines.map(::ItemLineView).toTypedArray()
    val opinion: OpinionView? = card.opinion?.let(::OpinionView)
    val privateNotes: String? = card.privateNotes
    val crossedOut: Array<CrossedOutItemLineView> = card.crossedOut.map { CrossedOutItemLineView(it.line, it.facts) }.toTypedArray()
    val crossedOutNotes: Array<CrossedOutItemLineView> = card.crossedOutNotes.map { CrossedOutItemLineView(it, facts = null) }.toTypedArray()
    val rubbingId: String? = card.rubbingId
    val entry: LineDraftView? = card.entry?.let(::LineDraftView)
    val notesDraft: NoteDraftView? = card.notesDraft?.let(::NoteDraftView)
    val offersOpinion: Boolean = card.offersOpinion
    val offersFinish: Boolean = card.offersFinish
}

/**
 * @property date `2015`, `2015-03`, or `2015-03-14`, or `null` for a line without a date
 * @property venue where the user saw it, in words, or `null`
 * @property extent how much of the game the user played, in words, or `null`
 * @property time the hours of the play in words, or `null`
 * @property isSaving the server doesn't have the line yet, so the user can't change it
 */
@JsExport
class ItemLineView internal constructor(line: CardLine) {
    val id: String = line.line.id
    val date: String? = line.line.date
    val rating: RatingView? = line.line.rating?.let(::RatingView)
    val review: String? = line.line.review
    val venue: MessageView? = line.facts.venue?.let(::MessageView)
    val extent: MessageView? = line.facts.extent?.let(::MessageView)
    val time: MessageView? = line.facts.time?.let(::MessageView)
    val isSaving: Boolean = !line.isSaved
}

/**
 * @property kind `READ`, `OPINION`, or `NOTES`
 * @property linesAbove the number of [ItemCardView.lines] above this one
 */
@JsExport
class CrossedOutItemLineView internal constructor(line: CrossedOutLine, facts: LineFacts?) {
    val id: String = line.id
    val kind: String = line.kind.name
    val date: String? = line.date
    val rating: RatingView? = line.ratingQuarters?.let { Rating.ofQuarters(it).valueOrNull() }?.let(::RatingView)
    val text: String? = line.text
    val venue: MessageView? = facts?.venue?.let(::MessageView)
    val extent: MessageView? = facts?.extent?.let(::MessageView)
    val time: MessageView? = facts?.time?.let(::MessageView)
    val linesAbove: Int = line.readsAbove
    val isSaving: Boolean = isUnsaved(line.id)
}

/**
 * See `LineDraft` in `shared/client`.
 *
 * @property venue `CINEMA`, `HOME`, `ELSEWHERE`, or `null`
 * @property extent `STORY`, `EVERYTHING`, or `null`
 */
@JsExport
class LineDraftView internal constructor(draft: LineDraft) {
    val isOpinion: Boolean = draft.isOpinion
    val lineId: String? = draft.lineId
    val date: String = draft.date
    val understoodDate: String? = draft.understoodDate
    val dateProblem: MessageView? = draft.dateProblem?.let(::MessageView)
    val rating: RatingView? = draft.rating?.let(::RatingView)
    val review: String = draft.review
    val reviewRemaining: Int? = draft.reviewRemaining
    val reviewProblem: MessageView? = draft.reviewProblem?.let(::MessageView)
    val venue: String? = draft.venue?.name
    val extent: String? = draft.extent?.name
    val time: String = draft.time
    val timeProblem: MessageView? = draft.timeProblem?.let(::MessageView)
    val isSaving: Boolean = draft.isSaving
}

/** See `NoteDraft` in `shared/client`. */
@JsExport
class NoteDraftView internal constructor(draft: NoteDraft) {
    val text: String = draft.text
    val remaining: Int? = draft.remaining
    val problem: MessageView? = draft.problem?.let(::MessageView)
    val isSaving: Boolean = draft.isSaving
}

/**
 * @property status the built-in status for `setStatus`, or `null`
 * @property statusId the ID of a status of the user for `setCustomStatus`, or `null`
 * @property name the name of a built-in status, or `null` for a status of the user, which has [ownName]
 * @property color `#rrggbb`, or `null` for a built-in status
 */
@JsExport
class ItemStatusOptionView internal constructor(option: ItemStatusOption) {
    val status: String? = (option.status as? StatusRef.BuiltIn)?.status?.name
    val statusId: String? = (option.status as? StatusRef.Custom)?.statusId
    val name: MessageView? = option.name?.let(::MessageView)
    val ownName: String? = option.ownName
    val color: String? = option.color?.toString()
    val isSelected: Boolean = option.isSelected
    val itemCount: Int = option.itemCount
}

/** See `ItemStatusDraft` in `shared/client`. */
@JsExport
class ItemStatusDraftView internal constructor(draft: ItemStatusDraft) {
    val statusId: String? = draft.statusId
    val name: String = draft.name
    val color: String = draft.color
    val nameProblem: MessageView? = draft.nameProblem?.let(::MessageView)
    val colorProblem: MessageView? = draft.colorProblem?.let(::MessageView)
    val isSaving: Boolean = draft.isSaving
}

/**
 * A copy of a game, or a form in which it came out. Create one for the actions with [gameCopy].
 *
 * @property platform a value of `GamePlatform`. [getGamePlatforms] has all.
 * @property caseFamily a value of `GameCase`, for example `BIG_BOX` or `DIGITAL`
 * @property store a value of `GameStore`, only for `PC`, or `null`
 * @property ownName the name of a platform that the app doesn't know, or `null`. Only for `OTHER`, together with [ownCode].
 * @property code the mark on the spine and on the stamp, or `null`
 */
@JsExport
class GameCopyView internal constructor(internal val copy: GameCopy) {
    val platform: String = copy.edition.platform.name
    val platformTitle: String = copy.edition.ownPlatform?.name ?: copy.edition.platform.title
    val caseFamily: String = copy.edition.case.name
    val store: String? = copy.store?.name
    val storeTitle: String? = copy.store?.title
    val ownName: String? = copy.edition.ownPlatform?.name
    val ownCode: String? = copy.edition.ownPlatform?.code
    val code: String? = copy.code
}

/** See [GameCopyView] for the parameters. */
@JsExport
fun gameCopy(platform: String, caseFamily: String, store: String? = null, ownName: String? = null, ownCode: String? = null): GameCopyView {
    val own = if (ownName == null && ownCode == null) null else OwnPlatform(ownName.orEmpty(), ownCode.orEmpty())
    return GameCopyView(GameCopy(GameEdition(GamePlatform.valueOf(platform), GameCase.valueOf(caseFamily), own), store?.let(GameStore::valueOf)))
}

/**
 * @property code the mark on the spine, or `null` for `OTHER`
 * @property group `PLAYSTATION`, `XBOX`, `NINTENDO_TELEVISION`, `NINTENDO_HANDHELD`, `PC`, `PHONE`, or `OTHER`
 * @property usualCase the case that most of its games have
 */
@JsExport
class GamePlatformView internal constructor(platform: GamePlatform) {
    val platform: String = platform.name
    val code: String? = platform.code
    val title: String = platform.title
    val group: String = platform.group.name
    val usualCase: String = platform.usualCase.name
}

/** All platforms in the order of the drawer. */
@JsExport
fun getGamePlatforms(): Array<GamePlatformView> = GamePlatform.entries.map(::GamePlatformView).toTypedArray()

@JsExport
class GameStoreView internal constructor(store: GameStore) {
    val store: String = store.name
    val code: String = store.code
    val title: String = store.title
}

/** The stores of PC games. */
@JsExport
fun getGameStores(): Array<GameStoreView> = GameStore.entries.map(::GameStoreView).toTypedArray()
