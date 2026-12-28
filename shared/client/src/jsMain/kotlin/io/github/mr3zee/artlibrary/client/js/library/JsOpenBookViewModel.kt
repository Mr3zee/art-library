@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.library

import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.ProblemView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.library.BookFace
import io.github.mr3zee.artlibrary.client.library.OpenBookState
import io.github.mr3zee.artlibrary.client.library.OpenBookViewModel
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.clothPalette
import io.github.mr3zee.artlibrary.domain.toWords

/**
 * @param dateOrder `DAY_FIRST` or `MONTH_FIRST`: the order of the region of the user, for a date such as `3/4/2015`
 * @param writeDate the text of a date such as `2015-03-14`, `2015-03`, or `2015` in the region of the user. Without it, the day is first.
 */
@JsExport
@JsName("createOpenBookViewModel")
fun createJsOpenBookViewModel(gateway: JsGateway, dateOrder: String, writeDate: ((String) -> String)? = null): JsOpenBookViewModel =
    JsOpenBookViewModel(
        gateway.session.run { OpenBookViewModel(gateway.library, drafts, DateOrder.valueOf(dateOrder), api.sharing, writeDate = writerOf(writeDate)) },
    )

/** The written dates of the web app. Its function gets and returns a text: `2015-03-14` becomes `March 14, 2015`. */
internal fun writerOf(writeDate: ((String) -> String)?): (PartialDate) -> String =
    if (writeDate == null) PartialDate::toWords else { date -> writeDate(date.toString()) }

/** The colors for the ribbons of the user, for [JsOpenBookViewModel.chooseStatusColor]. */
@JsExport
fun getStatusColors(): Array<String> = clothPalette.map { it.toString() }.toTypedArray()

/** See `OpenBookViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("OpenBookViewModel")
class JsOpenBookViewModel internal constructor(private val model: OpenBookViewModel) :
    JsViewModel<OpenBookView>(model.toViewSource(BookViewCache().let { books -> { OpenBookView(it, books.view(it.book)) } })) {
    fun pullOut(itemId: String) {
        model.pullOut(itemId)
    }

    fun putBack() {
        model.putBack()
    }

    fun dismissProblem() {
        model.dismissProblem()
    }

    fun tryAgain() {
        model.tryAgain()
    }

    fun writeEntry(date: String = "") {
        model.writeEntry(date)
    }

    fun editEntry(readId: String) {
        model.editEntry(readId)
    }

    fun writeOpinion() {
        model.writeOpinion()
    }

    fun typeDate(text: String) {
        model.typeDate(text)
    }

    fun finishDate() {
        model.finishDate()
    }

    /** @param quarters 4 to 40: the rating times 4, or `null` to remove the stamp */
    fun stampRating(quarters: Int?) {
        model.stampRating(quarters)
    }

    fun typeReview(text: String) {
        model.typeReview(text)
    }

    fun cancelEntry() {
        model.cancelEntry()
    }

    fun saveEntry() {
        model.saveEntry()
    }

    fun crossOut(readId: String) {
        model.crossOut(readId)
    }

    fun crossOutOpinion() {
        model.crossOutOpinion()
    }

    fun writeAgain(lineId: String) {
        model.writeAgain(lineId)
    }

    /** The first call starts it, and [OpenBookView.rubbingId] has the line then. The second call deletes the line for good. */
    fun rubOut(lineId: String) {
        model.rubOut(lineId)
    }

    fun leaveLine() {
        model.leaveLine()
    }

    fun openNotes() {
        model.openNotes()
    }

    fun typeNotes(text: String) {
        model.typeNotes(text)
    }

    fun cancelNotes() {
        model.cancelNotes()
    }

    fun saveNotes() {
        model.saveNotes()
    }

    fun crossOutNotes() {
        model.crossOutNotes()
    }

    /** Hides the book from all friends, or shows it again. [BookView.isHidden] has the state. */
    fun setHidden(isHidden: Boolean) {
        model.setHidden(isHidden)
    }

    /** @param status `NOT_STARTED`, `IN_PROGRESS`, `FINISHED`, `POSTPONED`, or `DROPPED` */
    fun setStatus(status: String) {
        model.setStatus(StatusRef.BuiltIn(BuiltInStatus.valueOf(status)))
    }

    fun setCustomStatus(statusId: String) {
        model.setStatus(StatusRef.Custom(statusId))
    }

    /** @param format `PAPER`, `EBOOK`, `AUDIOBOOK`, or `null` */
    fun setFormat(format: String?) {
        model.setFormat(format?.let(BookFormat::valueOf))
    }

    fun writeStatus() {
        model.writeStatus()
    }

    fun editStatus(statusId: String) {
        model.editStatus(statusId)
    }

    fun typeStatusName(text: String) {
        model.typeStatusName(text)
    }

    fun chooseStatusColor(color: String) {
        model.chooseStatusColor(color)
    }

    fun cancelStatus() {
        model.cancelStatus()
    }

    fun saveStatus() {
        model.saveStatus()
    }

    /** @param replacement the name of the built-in status for the books that have the removed one */
    fun removeStatus(statusId: String, replacement: String = BuiltInStatus.NOT_STARTED.name) {
        model.removeStatus(statusId, BuiltInStatus.valueOf(replacement))
    }
}

/**
 * See `OpenBookState` in `shared/client`.
 *
 * @property book the book that the user pulled out, or `null`. The object stays the same while the user types.
 */
@JsExport
class OpenBookView internal constructor(state: OpenBookState, val book: BookView?) {
    val entry: EntryView? = state.entry?.let(::EntryView)
    val offersOpinion: Boolean = state.offersOpinion
    val privateNotes: String? = state.privateNotes
    val crossedOutNotes: Array<CrossedOutLineView> = state.crossedOutNotes.map(::CrossedOutLineView).toTypedArray()
    val rubbingId: String? = state.rubbingId
    val notesDraft: NotesDraftView? = state.notesDraft?.let(::NotesDraftView)
    val statuses: Array<StatusOptionView> = state.statuses.options.map(::StatusOptionView).toTypedArray()
    val statusLimitReason: MessageView? = state.statuses.limitReason?.let(::MessageView)
    val statusDraft: StatusDraftView? = state.statuses.draft?.let(::StatusDraftView)
    val shelfOnlyReason: MessageView? = state.shelfOnlyReason?.let(::MessageView)
    val problem: ProblemView? = state.problem?.let(::ProblemView)
    val canTryAgain: Boolean = state.canTryAgain
    val whyClosed: MessageView? = state.whyClosed?.let(::MessageView)
}

/** Returns the same object for an equal book, so React doesn't open the book again after each change of the state. */
internal class BookViewCache {
    private var last: BookView? = null

    fun view(face: BookFace?): BookView? {
        val view = if (face == null) null else last?.takeIf { it.face == face } ?: BookView(face)
        last = view
        return view
    }
}
