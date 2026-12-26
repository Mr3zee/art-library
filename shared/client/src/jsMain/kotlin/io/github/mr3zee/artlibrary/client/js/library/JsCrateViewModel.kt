@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.library

import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.friends.JsReadOnlyBookViewModel
import io.github.mr3zee.artlibrary.client.js.items.ItemCardView
import io.github.mr3zee.artlibrary.client.js.items.SeasonRowView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.library.CrateBook
import io.github.mr3zee.artlibrary.client.library.CrateFall
import io.github.mr3zee.artlibrary.client.library.CrateFloor
import io.github.mr3zee.artlibrary.client.library.CrateNotice
import io.github.mr3zee.artlibrary.client.library.CrateOrigin
import io.github.mr3zee.artlibrary.client.library.CrateShape
import io.github.mr3zee.artlibrary.client.library.CrateState
import io.github.mr3zee.artlibrary.client.library.CrateViewModel
import io.github.mr3zee.artlibrary.client.library.CratedSeason
import io.github.mr3zee.artlibrary.client.library.ReadOnlyBookViewModel

@JsExport
@JsName("createCrateViewModel")
fun createJsCrateViewModel(gateway: JsGateway): JsCrateViewModel = JsCrateViewModel(CrateViewModel(gateway.library))

/** The open book of the crate. The user can only read it. The book closes when it leaves the crate. */
@JsExport
@JsName("createCratedBookViewModel")
fun createJsCratedBookViewModel(gateway: JsGateway): JsReadOnlyBookViewModel =
    JsReadOnlyBookViewModel(ReadOnlyBookViewModel.ofCrate(gateway.library))

/** The place of a book in the crate, for example in `OwnedBookView.rowId`. No [RowView] has this ID. */
@JsExport
fun getCrateRowId(): String = CRATE_ROW_ID

/** See `CrateViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("CrateViewModel")
class JsCrateViewModel internal constructor(private val model: CrateViewModel) :
    JsViewModel<CrateView>(model.toViewSource(CrateViews()::view)) {
    /** Tells whether the crate has space for this book of the library, for example while the hand holds it over the crate. */
    fun fits(itemId: String): Boolean = model.fits(itemId)

    fun put(itemId: String) {
        model.put(itemId)
    }

    fun takeBack(itemId: String) {
        model.takeBack(itemId)
    }

    /** The first step before [empty]. */
    fun openFloor() {
        model.openFloor()
    }

    /** The first step before [dropOne]. */
    fun openFloorUnder(itemId: String) {
        model.openFloor(itemId)
    }

    fun closeFloor() {
        model.closeFloor()
    }

    fun empty() {
        model.empty()
    }

    fun dropOne(itemId: String) {
        model.dropOne(itemId)
    }

    fun dismissNotice() {
        model.dismissNotice()
    }
}

/**
 * @property books the oldest one first. It stands at the right wall.
 * @property isFull not even the thinnest book fits
 * @property floor `CLOSED`, `AJAR` after the first step, or `FALLING` until the server answers the second step
 * @property floorItemIds the books that will fall. Empty for a closed floor.
 * @property libraryNumber a [BookcaseView] with the same number shows the same library
 */
@JsExport
class CrateView internal constructor(state: CrateState, val books: Array<CrateBookView>) {
    val isFull: Boolean = state.isFull
    val floor: String = when (state.floor) {
        CrateFloor.Closed -> "CLOSED"
        is CrateFloor.Ajar -> "AJAR"
        is CrateFloor.Falling -> "FALLING"
    }
    val floorItemIds: Array<String> = when (val floor = state.floor) {
        CrateFloor.Closed -> emptyList()
        is CrateFloor.Ajar -> floor.itemIds
        is CrateFloor.Falling -> floor.itemIds
    }.toTypedArray()
    val lastFall: CrateFallView? = state.lastFall?.let(::CrateFallView)
    val notice: CrateNoticeView? = state.notice?.let(::CrateNoticeView)
    val libraryNumber: Int = state.libraryNumber
}

/** The space for the books in millimeters. See `CrateShape` in `shared/client`. A test of the room compares it with the crate object. */
@JsExport
class CrateShapeView internal constructor(shape: CrateShape) {
    val innerMm: Double = shape.innerMm
    val leanMm: Double = shape.leanMm
    val sideMm: Double = shape.sideMm
    val betweenPostsMm: Int = shape.betweenPostsMm
    val postMm: Double = shape.postMm
    val tallBookMm: Int = shape.tallBookMm
    val tallBookStartMm: Double = shape.tallBookStartMm
}

@JsExport
fun getCrateShape(): CrateShapeView = CrateShapeView(CrateShape())

/**
 * @property book with the thickness that it has in the crate. It is less than usual when the books are pressed together.
 * @property offsetMm from the left wall to the left edge of the foot of the book
 * @property origin the place where `takeBack` puts the book, or `null` when its shelf is gone
 */
@JsExport
class CrateBookView internal constructor(crated: CrateBook, val book: BookView) {
    val offsetMm: Double = crated.slot.offsetMm
    val origin: CrateOriginView? = crated.origin?.let(::CrateOriginView)
    val privateNotes: String? = crated.privateNotes
    val crossedOutNotes: Array<CrossedOutLineView> = crated.crossedOutNotes.map(::CrossedOutLineView).toTypedArray()
    val seasons: Array<CratedSeasonView> = crated.seasons.map(::CratedSeasonView).toTypedArray()
}

/** A season of a series in the crate, see `CratedSeason` in `shared/client`. */
@JsExport
class CratedSeasonView internal constructor(season: CratedSeason) {
    val row: SeasonRowView = SeasonRowView(season.row)
    val card: ItemCardView = ItemCardView(season.card)
}

/**
 * @property rowId the ID of the shelf, or [getCartRowId]
 * @property shelfName `null` for the cart
 */
@JsExport
class CrateOriginView internal constructor(origin: CrateOrigin) {
    val rowId: String = origin.target.place.rowId
    val shelfName: String? = origin.shelfName
}

/** @property number is different for each fall */
@JsExport
class CrateFallView internal constructor(fall: CrateFall) {
    val itemIds: Array<String> = fall.itemIds.toTypedArray()
    val number: Int = fall.number
}

/**
 * @property kind `NO_SPACE`, `CHANGED_ELSEWHERE`, `SHELF_IS_GONE`, or `NOT_SAVED`
 * @property itemId the book of `NO_SPACE` and `SHELF_IS_GONE`, or `null`
 */
@JsExport
class CrateNoticeView internal constructor(notice: CrateNotice) {
    val kind: String = when (notice) {
        is CrateNotice.NoSpace -> "NO_SPACE"
        CrateNotice.ChangedElsewhere -> "CHANGED_ELSEWHERE"
        is CrateNotice.ShelfIsGone -> "SHELF_IS_GONE"
        is CrateNotice.NotSaved -> "NOT_SAVED"
    }
    val itemId: String? = when (notice) {
        is CrateNotice.NoSpace -> notice.itemId
        is CrateNotice.ShelfIsGone -> notice.itemId
        else -> null
    }
    val message: MessageView = MessageView(notice.message)
}

/** Returns the same objects for the books that didn't change, so React renders only the others. */
private class CrateViews {
    private class Cached(val crated: CrateBook, val view: CrateBookView)

    private var books = emptyMap<String, Cached>()

    fun view(state: CrateState): CrateView {
        val old = books
        val next = state.books.map { crated ->
            val cached = old[crated.face.itemId]
            if (cached != null && cached.crated == crated) cached
            else Cached(crated, CrateBookView(crated, cached?.takeIf { it.crated.face === crated.face }?.view?.book ?: BookView(crated.face)))
        }
        books = next.associateBy { it.crated.face.itemId }
        return CrateView(state, next.map { it.view }.toTypedArray())
    }
}
