@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.books

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.client.books.BookInHand
import io.github.mr3zee.artlibrary.client.books.CardCatalogState
import io.github.mr3zee.artlibrary.client.books.CardCatalogViewModel
import io.github.mr3zee.artlibrary.client.books.CoverState
import io.github.mr3zee.artlibrary.client.books.IsbnList
import io.github.mr3zee.artlibrary.client.books.ListLine
import io.github.mr3zee.artlibrary.client.books.ManualCard
import io.github.mr3zee.artlibrary.client.books.ManualField
import io.github.mr3zee.artlibrary.client.books.NewItem
import io.github.mr3zee.artlibrary.client.books.OwnedBook
import io.github.mr3zee.artlibrary.client.books.ResultCard
import io.github.mr3zee.artlibrary.client.js.FieldView
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.ProblemView
import io.github.mr3zee.artlibrary.client.js.library.BookView
import io.github.mr3zee.artlibrary.client.js.library.BookViewCache
import io.github.mr3zee.artlibrary.client.js.library.getCartRowId
import io.github.mr3zee.artlibrary.client.js.library.rowId
import io.github.mr3zee.artlibrary.client.js.library.writerOf
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.toMessage
import io.github.mr3zee.artlibrary.domain.CatalogText
import io.github.mr3zee.artlibrary.domain.DateOrder
import org.khronos.webgl.ArrayBuffer
import org.khronos.webgl.Int8Array
import org.khronos.webgl.Uint8Array

/** @param dateOrder `DAY_FIRST` or `MONTH_FIRST`: the order of the locale of the user, for a date such as `3/4/2015` */
@JsExport
@JsName("createCardCatalogViewModel")
fun createJsCardCatalogViewModel(gateway: JsGateway, dateOrder: String, writeDate: ((String) -> String)? = null): JsCardCatalogViewModel =
    JsCardCatalogViewModel(CardCatalogViewModel(
        gateway.session.api.books, gateway.library, gateway.session.drafts,
        DateOrder.valueOf(dateOrder), writeDate = writerOf(writeDate),
    ))

/** See `CardCatalogViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("CardCatalogViewModel")
class JsCardCatalogViewModel internal constructor(private val model: CardCatalogViewModel) :
    JsViewModel<CardCatalogView>(
        model.toViewSource(BookViewCache().let { books -> { CardCatalogView(it, books.view(it.inHand?.face)) } }),
    ) {
    fun type(text: String) {
        model.type(text)
    }

    fun submit() {
        model.submit()
    }

    fun choose(index: Int) {
        model.choose(index)
    }

    fun placeOnShelf(shelfId: String, index: Int = Int.MAX_VALUE) {
        model.placeOnShelf(shelfId, index)
    }

    fun placeOnCart(index: Int = Int.MAX_VALUE) {
        model.placeOnCart(index)
    }

    fun putAway() {
        model.putAway()
    }

    fun writeByHand() {
        model.writeByHand()
    }

    /** Opens the card of a book in the room that the user wrote by hand. `isManual` of the book tells it. */
    fun correctManual(itemId: String) {
        model.correctManual(itemId)
    }

    /** @param field [FieldView.field] of a field in [ManualCardView.fields] */
    fun typeManual(field: String, text: String) {
        model.typeManual(ManualField.valueOf(field), text)
    }

    fun finishManual(field: String) {
        model.finishManual(ManualField.valueOf(field))
    }

    fun cancelManual() {
        model.cancelManual()
    }

    /** @param content the result of `arrayBuffer()` of a `File` */
    fun addCover(content: ArrayBuffer, contentType: String) {
        model.addCover(Int8Array(content).unsafeCast<ByteArray>(), contentType)
    }

    /** @param content the result of `bytes()` of a `File` */
    fun addCoverBytes(content: Uint8Array, contentType: String) {
        val bytes = Int8Array(content.buffer, content.byteOffset, content.length)
        model.addCover(bytes.unsafeCast<ByteArray>(), contentType)
    }

    fun retryCover() {
        model.retryCover()
    }

    fun removeCover() {
        model.removeCover()
    }

    fun saveManual() {
        model.saveManual()
    }

    /** @param rowId the ID of a shelf, or [getCartRowId] */
    fun addList(text: String, rowId: String) {
        model.addList(text, if (rowId == getCartRowId()) ItemPlace.Cart else ItemPlace.OnShelf(rowId))
    }

    fun typeList(text: String) {
        model.typeList(text)
    }

    /** @param index the position in [IsbnListView.lines] */
    fun correctLine(index: Int, text: String) {
        model.correctLine(index, text)
    }

    /** @param index the position in [IsbnListView.lines] */
    fun writeLineByHand(index: Int) {
        model.writeLineByHand(index)
    }

    fun lookAgain() {
        model.lookAgain()
    }

    fun continueList() {
        model.continueList()
    }

    fun stopList() {
        model.stopList()
    }

    fun forgetList() {
        model.forgetList()
    }
}

/**
 * See `CardCatalogState` in `shared/client`.
 *
 * @property meaning `BLANK`, `ISBN`, `WRONG_ISBN`, `SEARCH`, or `WRONG_SEARCH`
 * @property isbn13 the ISBN-13 of a valid ISBN, or `null`
 * @property isConverted the user wrote an ISBN-10
 * @property textProblem the reason why the text is wrong, or `null`
 */
@JsExport
class CardCatalogView internal constructor(state: CardCatalogState, bookInHand: BookView?) {
    val text: String = state.text
    val meaning: String = when (state.meaning) {
        CatalogText.Blank -> "BLANK"
        is CatalogText.Isbn -> "ISBN"
        is CatalogText.WrongIsbn -> "WRONG_ISBN"
        is CatalogText.Search -> "SEARCH"
        is CatalogText.WrongSearch -> "WRONG_SEARCH"
    }
    val isbn13: String? = (state.meaning as? CatalogText.Isbn)?.isbn?.value
    val isConverted: Boolean = (state.meaning as? CatalogText.Isbn)?.isConverted == true
    val textProblem: MessageView? = when (val meaning = state.meaning) {
        is CatalogText.WrongIsbn -> MessageView(meaning.error.toMessage())
        is CatalogText.WrongSearch -> MessageView(meaning.problem.toMessage())
        else -> null
    }
    val isBusy: Boolean = state.isBusy
    val cards: Array<ResultCardView> = state.cards.map(::ResultCardView).toTypedArray()
    val problem: ProblemView? = state.problem?.let(::ProblemView)
    val offersManual: Boolean = state.offersManual
    val manual: ManualCardView? = state.manual?.let(::ManualCardView)
    val inHand: BookInHandView? = state.inHand?.let { hand -> bookInHand?.let { BookInHandView(hand, it) } }
    val lastPlaced: NewItemView? = state.lastPlaced?.let(::NewItemView)
    val list: IsbnListView? = state.list?.let(::IsbnListView)
    val listText: String = state.listText
}

/** @property owned the place of the book when the library has it, or `null` */
@JsExport
class ResultCardView internal constructor(card: ResultCard) {
    val title: String = card.candidate.title
    val authors: Array<String> = card.candidate.authors.toTypedArray()
    val publishYear: Int? = card.candidate.publishYear
    val publisher: String? = card.candidate.publisher
    val isbn13: String? = card.candidate.isbn13
    val owned: OwnedBookView? = card.owned?.let(::OwnedBookView)
}

/**
 * @property rowId the ID of the shelf, or [getCartRowId], or `getCrateRowId`
 * @property message the place in words
 */
@JsExport
class OwnedBookView internal constructor(owned: OwnedBook) {
    val itemId: String = owned.itemId
    val rowId: String = owned.place.rowId
    val message: MessageView = MessageView(owned.message)
}

/** @property book its `itemId` is the ID of the edition. The object stays the same while the book is in the hand. */
@JsExport
class BookInHandView internal constructor(hand: BookInHand, val book: BookView) {
    val owned: OwnedBookView? = hand.owned?.let(::OwnedBookView)
    val isPlacing: Boolean = hand.isPlacing
    val problem: ProblemView? = hand.problem?.let(::ProblemView)
}

/**
 * The place of a new item. `lastPlaced` of the bookcase also has its board.
 *
 * @property rowId the ID of the shelf, or [getCartRowId]
 * @property number is different for each new item
 */
@JsExport
class NewItemView internal constructor(item: NewItem) {
    val itemId: String = item.itemId
    val rowId: String = item.place.rowId
    val index: Int = item.index
    val number: Int = item.number
}

/**
 * @property fields `TITLE`, `SUBTITLE`, `AUTHORS`, `PUBLISHER`, `PUBLISH_DATE`, `PAGE_COUNT`, `LANGUAGE`, `ISBN`,
 * `HEIGHT`, `WIDTH`, and `THICKNESS`, always in this order
 * @property understoodAuthors the names that the app reads in the text
 * @property understoodDate the date in words, or `null` when the text isn't a date
 * @property editionId the edition that the card corrects, or `null` for a new book
 * @property itemId the book in the room that the card corrects, or `null`
 */
@JsExport
class ManualCardView internal constructor(card: ManualCard) {
    val fields: Array<FieldView> =
        ManualField.entries.map { FieldView(it.name, card.texts[it].orEmpty(), card.problems[it]?.let(::MessageView)) }.toTypedArray()
    val understoodAuthors: Array<String> = card.understoodAuthors.toTypedArray()
    val understoodDate: String? = card.understoodDate
    val cover: CoverStateView = CoverStateView(card.cover)
    val isSaving: Boolean = card.isSaving
    val editionId: String? = card.editionId
    val itemId: String? = card.itemId
    val problem: ProblemView? = card.problem?.let(::ProblemView)
}

/**
 * @property state `NONE`, `UPLOADING`, `READY`, or `FAILED`
 * @property coverUrl the address of a ready picture, or `null`
 * @property failure `EMPTY`, `TOO_LARGE`, `NOT_AN_IMAGE`, `SERVER_BUSY`, `OTHER`, or `null`
 * @property problem the failure for the user, or `null`
 * @property canRetry `retryCover` can send the same picture again
 */
@JsExport
class CoverStateView internal constructor(cover: CoverState) {
    val state: String = when (cover) {
        CoverState.None -> "NONE"
        CoverState.Uploading -> "UPLOADING"
        is CoverState.Ready -> "READY"
        is CoverState.Failed -> "FAILED"
    }
    val coverUrl: String? = (cover as? CoverState.Ready)?.cover?.coverUrl
    val failure: String? = (cover as? CoverState.Failed)?.reason?.name
    val problem: MessageView? = (cover as? CoverState.Failed)?.message?.let(::MessageView)
    val canRetry: Boolean = (cover as? CoverState.Failed)?.canRetry == true
}

/**
 * @property rowId the ID of the shelf that gets the books, or [getCartRowId]
 */
@JsExport
class IsbnListView internal constructor(list: IsbnList) {
    val lines: Array<ListLineView> = list.lines.map(::ListLineView).toTypedArray()
    val rowId: String = list.place.rowId
    val isRunning: Boolean = list.isRunning
    val problem: ProblemView? = list.problem?.let(::ProblemView)
}

/**
 * @property state `WAITING`, `RUNNING`, `ADDED`, `OWNED`, `TWICE`, or `FAILED`
 * @property title the title of the new book, or `null`
 * @property note the reason why the line has no new book, or `null`
 */
@JsExport
class ListLineView internal constructor(line: ListLine) {
    val text: String = line.text
    val state: String = line.state.name
    val title: String? = line.title
    val note: MessageView? = line.note?.let(::MessageView)
    val itemId: String? = line.itemId
    val correction: String? = line.correction
}
