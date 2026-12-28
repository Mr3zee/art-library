@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.friends

import io.github.mr3zee.artlibrary.client.friends.CopyOutcome
import io.github.mr3zee.artlibrary.client.friends.CopyState
import io.github.mr3zee.artlibrary.client.friends.CopyViewModel
import io.github.mr3zee.artlibrary.client.friends.OwnCopy
import io.github.mr3zee.artlibrary.client.friends.VisitPhase
import io.github.mr3zee.artlibrary.client.friends.VisitProgress
import io.github.mr3zee.artlibrary.client.friends.VisitState
import io.github.mr3zee.artlibrary.client.friends.VisitViewModel
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.ProblemView
import io.github.mr3zee.artlibrary.client.js.library.BookView
import io.github.mr3zee.artlibrary.client.js.library.BookViewCache
import io.github.mr3zee.artlibrary.client.js.library.BookcaseView
import io.github.mr3zee.artlibrary.client.js.library.BookcaseViews
import io.github.mr3zee.artlibrary.client.js.library.rowId
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.library.ReadOnlyBookViewModel
import io.github.mr3zee.artlibrary.client.library.ReadOnlyBookcaseViewModel
import io.github.mr3zee.artlibrary.domain.Wing

@JsExport
@JsName("createVisitViewModel")
fun createJsVisitViewModel(gateway: JsGateway): JsVisitViewModel = JsVisitViewModel(VisitViewModel(gateway.session.visit))

/** The way to the room of a friend and back. See `VisitStore` in `shared/client` for the rules. */
@JsExport
@JsName("VisitViewModel")
class JsVisitViewModel internal constructor(private val model: VisitViewModel) :
    JsViewModel<VisitView>(model.toViewSource(::VisitView)) {
    /** @param wing the room of the friend: `BOOKS`, `VIDEO`, or `GAMES` */
    fun start(friendId: String, wing: String = Wing.BOOKS.name) {
        model.start(friendId, Wing.valueOf(wing))
    }

    /** Another room of the same friend: one of [VisitView.wings]. */
    fun goTo(wing: String) {
        model.goTo(Wing.valueOf(wing))
    }

    fun tryAgain() {
        model.tryAgain()
    }

    /** Call it at each focus of the window. */
    fun refresh() {
        model.refresh()
    }

    /** Call it when the books of a room in the phase `CLOSING` are out of the view. */
    fun finishClosing() {
        model.finishClosing()
    }

    fun leave() {
        model.leave()
    }

    /** Call it after the images of [VisitView.endedCoverUrls] are dropped. */
    fun forgetCovers() {
        model.forgetCovers()
    }
}

/**
 * See `VisitState` in `shared/client`.
 *
 * @property phase `HOME`, `WAITING`, `LOADING`, `OPEN`, `CLOSING`, or `REFUSED`. The user can enter from `LOADING`. `CLOSING` has no reason.
 * @property friendId the friend, or `null` at home
 * @property address the complete address. Always show it with the [displayName].
 * @property wing the room of the friend that the user visits: `BOOKS`, `VIDEO`, or `GAMES`
 * @property wings the rooms that the friend shows, in the order of the friend. `null`: nobody told it yet.
 * @property isRoomThere `false`: the friend doesn't show this room, and it is empty. Say only that it isn't there.
 * @property refusal the reason in the phase `REFUSED`, or `null`
 * @property endedCoverUrls the images that the scene must drop, with the drawn titles of the books of the friend
 */
@JsExport
class VisitView internal constructor(state: VisitState) {
    val phase: String = when (state.phase) {
        VisitPhase.Home -> "HOME"
        VisitPhase.Waiting -> "WAITING"
        VisitPhase.Loading -> "LOADING"
        VisitPhase.Open -> "OPEN"
        VisitPhase.Closing -> "CLOSING"
        is VisitPhase.Refused -> "REFUSED"
    }
    val friendId: String? = state.host?.friendId
    val address: String? = state.host?.address
    val displayName: String? = state.host?.displayName
    val wing: String = state.wing.name
    val wings: Array<String>? = state.wings?.map { it.name }?.toTypedArray()
    val isRoomThere: Boolean = state.isRoomThere
    val progress: VisitProgressView? = state.progress?.let(::VisitProgressView)
    val refusal: VisitRefusalView? = (state.phase as? VisitPhase.Refused)?.let(::VisitRefusalView)
    val endedCoverUrls: Array<String> = state.endedCovers.toTypedArray()
}

/**
 * @property start 1, and one more each time that the friend changes the library during the load
 * @property pages the pages so far. The number of all pages isn't known before the last one.
 * @property share the loaded part of the books, from 0 to 1
 */
@JsExport
class VisitProgressView internal constructor(progress: VisitProgress) {
    val start: Int = progress.start
    val pages: Int = progress.pages
    val books: Int = progress.books
    val bookCount: Int = progress.bookCount
    val share: Double = progress.share
}

/**
 * @property kind `OFFLINE`, `TOO_LARGE`, `CHANGING`, `LOCK_CHECK`, `PAUSED`, `NOT_FRIENDS`, `INCOMPATIBLE`, or `UNAVAILABLE`
 */
@JsExport
class VisitRefusalView internal constructor(phase: VisitPhase.Refused) {
    val kind: String = phase.refusal.name
    val message: MessageView = MessageView(phase.refusal.message)
    val canTryAgain: Boolean = phase.refusal.canTryAgain
}

/** The bookcase of the friend of the current visit. It is empty at home. */
@JsExport
@JsName("createVisitedBookcaseViewModel")
fun createJsVisitedBookcaseViewModel(gateway: JsGateway): JsReadOnlyBookcaseViewModel =
    JsReadOnlyBookcaseViewModel(ReadOnlyBookcaseViewModel(gateway.session.visit))

/** It has the snapshot of `BookcaseViewModel`, and no action that changes something. See `ReadOnlyBookcaseViewModel` in `shared/client`. */
@JsExport
@JsName("ReadOnlyBookcaseViewModel")
class JsReadOnlyBookcaseViewModel internal constructor(private val model: ReadOnlyBookcaseViewModel) :
    JsViewModel<BookcaseView>(model.toViewSource(BookcaseViews()::view)) {
    fun pickUp(itemId: String) {
        model.pickUp(itemId)
    }

    fun putBack() {
        model.putBack()
    }
}

/** The open book of the friend of the current visit. */
@JsExport
@JsName("createVisitedBookViewModel")
fun createJsVisitedBookViewModel(gateway: JsGateway): JsReadOnlyBookViewModel =
    JsReadOnlyBookViewModel(ReadOnlyBookViewModel(gateway.session.visit))

/** An open book that the user can only read. */
@JsExport
@JsName("ReadOnlyBookViewModel")
class JsReadOnlyBookViewModel internal constructor(private val model: ReadOnlyBookViewModel) :
    JsViewModel<ReadOnlyBookView>(model.toViewSource(BookViewCache().let { books -> { ReadOnlyBookView(books.view(it.book)) } })) {
    fun pullOut(itemId: String) {
        model.pullOut(itemId)
    }

    fun putBack() {
        model.putBack()
    }
}

/** @property book the book that the user pulled out, or `null` */
@JsExport
class ReadOnlyBookView internal constructor(val book: BookView?)

@JsExport
@JsName("createCopyViewModel")
fun createJsCopyViewModel(gateway: JsGateway): JsCopyViewModel =
    JsCopyViewModel(CopyViewModel(gateway.session.copies, gateway.library))

/** The copies of a friend's books. See `CopyStore` in `shared/client` for the rules. */
@JsExport
@JsName("CopyViewModel")
class JsCopyViewModel internal constructor(private val model: CopyViewModel) :
    JsViewModel<CopyView>(model.toViewSource(::CopyView)) {
    /** Copies a book of the friend to the own wishlist. */
    fun copy(visitedItemId: String) {
        model.copy(visitedItemId)
    }

    /** Copies a book of the friend to the end of an own shelf. */
    fun copyToShelf(visitedItemId: String, shelfId: String) {
        model.copyToShelf(visitedItemId, shelfId)
    }

    fun takeBack(itemId: String) {
        model.takeBack(itemId)
    }

    fun unpack() {
        model.unpack()
    }

    fun dismissLast() {
        model.dismissLast()
    }

    fun dismissProblem() {
        model.dismissProblem()
    }
}

/** See `CopyState` in `shared/client`. @property copying the IDs of the friend's books that the app copies now */
@JsExport
class CopyView internal constructor(state: CopyState) {
    val copies: Array<OwnCopyView> = state.copies.map(::OwnCopyView).toTypedArray()
    val copying: Array<String> = state.copying.toTypedArray()
    val last: CopyOutcomeView? = state.last?.let(::CopyOutcomeView)
    val problem: ProblemView? = state.problem?.let(::ProblemView)
}

/** @property itemId the ID in the own library. @property rowId the own shelf, or `getCartRowId()` */
@JsExport
class OwnCopyView internal constructor(copy: OwnCopy) {
    val itemId: String = copy.itemId
    val rowId: String = copy.place.rowId
}

/**
 * @property kind `ADDED`, `ADDED_WITHOUT_COVER`, `ALREADY_IN_LIBRARY`, `SOURCE_NOT_AVAILABLE`, `NOT_PLACED`, or `FAILED`
 * @property itemId the copy in the own library, or `null`
 * @property number is different for each result
 */
@JsExport
class CopyOutcomeView internal constructor(outcome: CopyOutcome) {
    val visitedItemId: String = outcome.visitedItemId
    val kind: String = outcome.kind.name
    val message: MessageView = MessageView(outcome.kind.message)
    val itemId: String? = outcome.itemId
    val number: Int = outcome.number
    val problem: ProblemView? = outcome.problem?.let(::ProblemView)
}
