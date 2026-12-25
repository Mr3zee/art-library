@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.items

import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.records.GamePart
import io.github.mr3zee.artlibrary.client.items.EpisodeRings
import io.github.mr3zee.artlibrary.client.items.ExtentOption
import io.github.mr3zee.artlibrary.client.items.FilmParts
import io.github.mr3zee.artlibrary.client.items.GameParts
import io.github.mr3zee.artlibrary.client.items.OpenFilmViewModel
import io.github.mr3zee.artlibrary.client.items.OpenGameViewModel
import io.github.mr3zee.artlibrary.client.items.OpenItemState
import io.github.mr3zee.artlibrary.client.items.OpenItemViewModel
import io.github.mr3zee.artlibrary.client.items.OpenSeriesViewModel
import io.github.mr3zee.artlibrary.client.items.SeasonRow
import io.github.mr3zee.artlibrary.client.items.SeriesParts
import io.github.mr3zee.artlibrary.client.items.TotalDraft
import io.github.mr3zee.artlibrary.client.items.VenueOption
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.ViewSource
import io.github.mr3zee.artlibrary.client.js.library.RatingView
import io.github.mr3zee.artlibrary.client.js.library.writerOf
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium

/**
 * The actions that an open film, an open series, and an open game share. See `OpenItemViewModel` in `shared/client` for their rules.
 */
@JsExport
@JsName("OpenItemViewModel")
abstract class JsOpenItemViewModel<out View : OpenItemView> internal constructor(
    private val item: OpenItemViewModel<*>,
    source: ViewSource<View>,
) : JsViewModel<View>(source) {
    fun pullOut(itemId: String) {
        item.pullOut(itemId)
    }

    fun putBack() {
        item.putBack()
    }

    fun dismissProblem() {
        item.dismissProblem()
    }

    fun tryAgain() {
        item.tryAgain()
    }

    fun writeEntry(date: String = "") {
        item.writeEntry(date)
    }

    fun editEntry(lineId: String) {
        item.editEntry(lineId)
    }

    fun writeOpinion() {
        item.writeOpinion()
    }

    fun typeDate(text: String) {
        item.typeDate(text)
    }

    /** The user left the date or the time, so the state can show a problem with it. */
    fun finishField() {
        item.finishField()
    }

    /** @param quarters 4 to 40: the rating times 4, or `null` to remove the stamp */
    fun stampRating(quarters: Int?) {
        item.stampRating(quarters)
    }

    fun typeReview(text: String) {
        item.typeReview(text)
    }

    fun cancelEntry() {
        item.cancelEntry()
    }

    fun saveEntry() {
        item.saveEntry()
    }

    /** Writes a line with this date from the line without an end. @param date the day of today, as the user writes a date */
    fun finishToday(date: String) {
        item.finishToday(date)
    }

    fun crossOut(lineId: String) {
        item.crossOut(lineId)
    }

    fun crossOutOpinion() {
        item.crossOutOpinion()
    }

    fun crossOutNotes() {
        item.crossOutNotes()
    }

    fun writeAgain(lineId: String) {
        item.writeAgain(lineId)
    }

    /** The first call starts it, and [ItemCardView.rubbingId] has the line then. The second call deletes the line for good. */
    fun rubOut(lineId: String) {
        item.rubOut(lineId)
    }

    fun leaveLine() {
        item.leaveLine()
    }

    fun openNotes() {
        item.openNotes()
    }

    fun typeNotes(text: String) {
        item.typeNotes(text)
    }

    fun cancelNotes() {
        item.cancelNotes()
    }

    fun saveNotes() {
        item.saveNotes()
    }

    /** @param status [ItemStatusOptionView.status] of one of the options */
    fun setStatus(status: String) {
        item.setStatus(StatusRef.BuiltIn(BuiltInStatus.valueOf(status)))
    }

    fun setCustomStatus(statusId: String) {
        item.setStatus(StatusRef.Custom(statusId))
    }

    fun setHidden(isHidden: Boolean) {
        item.setHidden(isHidden)
    }

    fun writeStatus() {
        item.writeStatus()
    }

    fun editStatus(statusId: String) {
        item.editStatus(statusId)
    }

    fun typeStatusName(text: String) {
        item.typeStatusName(text)
    }

    /** @param color `#rrggbb`. `getStatusColors` has the usual ones. */
    fun chooseStatusColor(color: String) {
        item.chooseStatusColor(color)
    }

    fun cancelStatus() {
        item.cancelStatus()
    }

    fun saveStatus() {
        item.saveStatus()
    }

    /** Its items get the status `NOT_STARTED`. */
    /** @param replacement the name of the built-in status for the items that have the removed one */
    fun removeStatus(statusId: String, replacement: String = BuiltInStatus.NOT_STARTED.name) {
        item.removeStatus(statusId, BuiltInStatus.valueOf(replacement))
    }
}

/**
 * @param gateway of the room with the films, see `getRoomGateway`
 * @param dateOrder `DAY_FIRST` or `MONTH_FIRST`: the order of the region of the user, for a date such as `3/4/2015`
 * @param writeDate the text of a date such as `2015-03-14`, `2015-03`, or `2015` in the region of the user. Without it, the day is first.
 */
@JsExport
@JsName("createOpenFilmViewModel")
fun createJsOpenFilmViewModel(gateway: JsGateway, dateOrder: String, writeDate: ((String) -> String)? = null): JsOpenFilmViewModel =
    JsOpenFilmViewModel(
        OpenFilmViewModel(gateway.library, gateway.session.drafts, DateOrder.valueOf(dateOrder), gateway.api.sharing, writeDate = writerOf(writeDate)),
    )

/** See `OpenFilmViewModel` in `shared/client`. */
@JsExport
@JsName("OpenFilmViewModel")
class JsOpenFilmViewModel internal constructor(private val model: OpenFilmViewModel) :
    JsOpenItemViewModel<OpenFilmView>(model, model.toViewSource(::OpenFilmView)) {
    /** @param venue `CINEMA`, `HOME`, `ELSEWHERE`, or `null` */
    fun chooseVenue(venue: String?) {
        model.chooseVenue(venue?.let(Venue::valueOf))
    }

    /** @param medium `VHS`, `DVD`, `BLU_RAY`, `UHD_BLU_RAY`, or `DIGITAL` */
    fun setMedium(medium: String, isOwned: Boolean) {
        model.setMedium(VideoMedium.valueOf(medium), isOwned)
    }
}

/** @property media the stamps of the copies: `VHS`, `DVD`, `BLU_RAY`, `UHD_BLU_RAY`, or `DIGITAL` */
@JsExport
class OpenFilmView internal constructor(state: OpenItemState<FilmParts>) : OpenItemView(state) {
    val media: Array<String> = state.parts?.media.orEmpty().map { it.name }.toTypedArray()
    val venues: Array<ChoiceView> = state.parts?.venues.toViews()
}

/** One value for an action, with its name in words. */
@JsExport
class ChoiceView internal constructor(val value: String, val name: MessageView)

private fun List<VenueOption>?.toViews(): Array<ChoiceView> = orEmpty().map { ChoiceView(it.venue.name, MessageView(it.name)) }.toTypedArray()

private fun List<ExtentOption>?.toExtentViews(): Array<ChoiceView> = orEmpty().map { ChoiceView(it.extent.name, MessageView(it.name)) }.toTypedArray()

/** See [createJsOpenFilmViewModel] for the parameters. */
@JsExport
@JsName("createOpenSeriesViewModel")
fun createJsOpenSeriesViewModel(gateway: JsGateway, dateOrder: String, writeDate: ((String) -> String)? = null): JsOpenSeriesViewModel =
    JsOpenSeriesViewModel(
        OpenSeriesViewModel(gateway.library, gateway.session.drafts, DateOrder.valueOf(dateOrder), gateway.api.sharing, writeDate = writerOf(writeDate)),
    )

/** See `OpenSeriesViewModel` in `shared/client`. In each function, the season 0 is the specials. */
@JsExport
@JsName("OpenSeriesViewModel")
class JsOpenSeriesViewModel internal constructor(private val model: OpenSeriesViewModel) :
    JsOpenItemViewModel<OpenSeriesView>(model, model.toViewSource(::OpenSeriesView)) {
    /** Opens the card in the can of a season. */
    fun openSeason(number: Int) {
        model.openSeason(number)
    }

    /** Opens the card of the series. */
    fun openSeries() {
        model.openSeries()
    }

    /** A press on a ring. @param episode from 1 */
    fun pressEpisode(season: Int, episode: Int) {
        model.pressEpisode(season, episode)
    }

    fun punchNext(season: Int) {
        model.punchNext(season)
    }

    fun unpunchLast(season: Int) {
        model.unpunchLast(season)
    }

    fun setEpisodes(season: Int, episodes: Int) {
        model.setEpisodes(season, episodes)
    }

    /** Closes all rings of a season. Its lines stay. */
    fun watchAgain(season: Int) {
        model.watchAgain(season)
    }

    /** @param venue `CINEMA`, `HOME`, `ELSEWHERE`, or `null` */
    fun chooseVenue(venue: String?) {
        model.chooseVenue(venue?.let(Venue::valueOf))
    }

    /** @param medium `VHS`, `DVD`, `BLU_RAY`, `UHD_BLU_RAY`, or `DIGITAL` */
    fun setMedium(medium: String, isOwned: Boolean) {
        model.setMedium(VideoMedium.valueOf(medium), isOwned)
    }
}

/** @property media see [OpenFilmView.media] */
@JsExport
class OpenSeriesView internal constructor(state: OpenItemState<SeriesParts>) : OpenItemView(state) {
    val seasons: Array<SeasonRowView> = state.parts?.seasons.orEmpty().map(::SeasonRowView).toTypedArray()
    val media: Array<String> = state.parts?.media.orEmpty().map { it.name }.toTypedArray()
    val venues: Array<ChoiceView> = state.parts?.venues.toViews()
}

/**
 * See `SeasonRow` in `shared/client`.
 *
 * @property state `NOT_STARTED`, `IN_PROGRESS`, or `FINISHED`
 * @property latestDate the date of the newest line, or `null`
 */
@JsExport
class SeasonRowView internal constructor(row: SeasonRow) {
    val number: Int = row.number
    val title: MessageView = MessageView(row.title)
    val name: String? = row.name
    val year: Int? = row.year
    val rings: EpisodeRingsView = EpisodeRingsView(row.rings)
    val counter: MessageView? = row.counter?.let(::MessageView)
    val state: String = row.state.name
    val hasLine: Boolean = row.latest != null
    val latestDate: String? = row.latest?.date
    val rating: RatingView? = row.rating?.let(::RatingView)
    val hasReview: Boolean = row.hasReview
    val isOpen: Boolean = row.isOpen
    val offersFinish: Boolean = row.offersFinish
    val offersWatchAgain: Boolean = row.offersWatchAgain
}

/** See `EpisodeRings` in `shared/client`. */
@JsExport
class EpisodeRingsView internal constructor(rings: EpisodeRings) {
    val count: Int? = rings.count
    val seen: Int = rings.seen
    val hasDial: Boolean = rings.hasDial
    val isComplete: Boolean = rings.isComplete
}

/** See [createJsOpenFilmViewModel] for the parameters. The [gateway] is the one of the room with the games. */
@JsExport
@JsName("createOpenGameViewModel")
fun createJsOpenGameViewModel(gateway: JsGateway, dateOrder: String, writeDate: ((String) -> String)? = null): JsOpenGameViewModel =
    JsOpenGameViewModel(
        OpenGameViewModel(gateway.library, gateway.session.drafts, DateOrder.valueOf(dateOrder), gateway.api.sharing, writeDate = writerOf(writeDate)),
    )

/** See `OpenGameViewModel` in `shared/client`. */
@JsExport
@JsName("OpenGameViewModel")
class JsOpenGameViewModel internal constructor(private val model: OpenGameViewModel) :
    JsOpenItemViewModel<OpenGameView>(model, model.toViewSource(::OpenGameView)) {
    /** @param extent `STORY`, `EVERYTHING`, or `null` */
    fun chooseExtent(extent: String?) {
        model.chooseExtent(extent?.let(PlayExtent::valueOf))
    }

    /** @param text hours, for example `12`, `12.5`, or `12:30` */
    fun typeTime(text: String) {
        model.typeTime(text)
    }

    fun openTotal() {
        model.openTotal()
    }

    fun typeTotal(text: String) {
        model.typeTotal(text)
    }

    fun cancelTotal() {
        model.cancelTotal()
    }

    /** A blank total goes back to the sum of the plays. */
    fun saveTotal() {
        model.saveTotal()
    }

    /** @param copy from [gameCopy] or from the state */
    fun addCopy(copy: GameCopyView) {
        model.addCopy(copy.copy)
    }

    /** Chooses the copy whose case is on the shelf. `null`: none. */
    fun chooseMainCopy(copy: GameCopyView?) {
        model.chooseMainCopy(copy?.copy)
    }

    fun removeCopy(copy: GameCopyView) {
        model.removeCopy(copy.copy)
    }
}

/** See `GameParts` in `shared/client`. */
@JsExport
class OpenGameView internal constructor(state: OpenItemState<GameParts>) : OpenItemView(state) {
    val total: MessageView? = state.parts?.total?.let(::MessageView)
    val isOwnTotal: Boolean = state.parts?.isOwnTotal == true
    val totalDraft: TotalDraftView? = state.parts?.totalDraft?.let(::TotalDraftView)
    val mainCopy: GameCopyView? = state.parts?.mainCopy?.let(::GameCopyView)
    val copies: Array<GameCopyView> = state.parts?.copies.orEmpty().map(::GameCopyView).toTypedArray()
    val editions: Array<GameCopyView> = state.parts?.editions.orEmpty().map { GameCopyView(GameCopy(it)) }.toTypedArray()
    val additions: Array<AdditionView> = state.parts?.additions.orEmpty().map(::AdditionView).toTypedArray()
    val extents: Array<ChoiceView> = state.parts?.extents.toExtentViews()
}

/** See `TotalDraft` in `shared/client`. */
@JsExport
class TotalDraftView internal constructor(draft: TotalDraft) {
    val text: String = draft.text
    val problem: MessageView? = draft.problem?.let(::MessageView)
    val isSaving: Boolean = draft.isSaving
}

/** @property kind `EXPANSION` or `DLC` */
@JsExport
class AdditionView internal constructor(part: GamePart) {
    val name: String = part.name
    val kind: String = part.kind.name
}
