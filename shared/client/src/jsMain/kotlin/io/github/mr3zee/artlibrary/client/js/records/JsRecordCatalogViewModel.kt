@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.records

import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageProblemView
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.books.NewItemView
import io.github.mr3zee.artlibrary.client.js.items.GameCopyView
import io.github.mr3zee.artlibrary.client.js.items.ItemFaceView
import io.github.mr3zee.artlibrary.client.js.items.RecordView
import io.github.mr3zee.artlibrary.client.js.library.BookView
import io.github.mr3zee.artlibrary.client.js.library.rowId
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.records.AdditionEntry
import io.github.mr3zee.artlibrary.client.records.CardField
import io.github.mr3zee.artlibrary.client.records.EditionEntry
import io.github.mr3zee.artlibrary.client.records.Letters
import io.github.mr3zee.artlibrary.client.records.OwnedItem
import io.github.mr3zee.artlibrary.client.records.PosterState
import io.github.mr3zee.artlibrary.client.records.RecordCard
import io.github.mr3zee.artlibrary.client.records.RecordCatalogState
import io.github.mr3zee.artlibrary.client.records.RecordCatalogViewModel
import io.github.mr3zee.artlibrary.client.records.RecordField
import io.github.mr3zee.artlibrary.client.records.RecordInHand
import io.github.mr3zee.artlibrary.client.records.RecordResult
import io.github.mr3zee.artlibrary.client.records.SeasonEntry
import io.github.mr3zee.artlibrary.client.records.SeasonField
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import org.khronos.webgl.ArrayBuffer
import org.khronos.webgl.Int8Array

/**
 * @param gateway of the room, see `getRoomGateway`
 * @param wing `VIDEO` or `GAMES`: the same room
 */
@JsExport
@JsName("createRecordCatalogViewModel")
fun createJsRecordCatalogViewModel(gateway: JsGateway, wing: String): JsRecordCatalogViewModel = JsRecordCatalogViewModel(
    RecordCatalogViewModel(gateway.api.records, gateway.api.books, gateway.library, gateway.session.drafts, Wing.valueOf(wing)),
)

/** See `RecordCatalogViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("RecordCatalogViewModel")
class JsRecordCatalogViewModel internal constructor(private val model: RecordCatalogViewModel) :
    JsViewModel<RecordCatalogView>(model.toViewSource(::RecordCatalogView)) {
    /** @param kind one of [RecordCatalogView.kinds] */
    fun chooseKind(kind: String) {
        model.chooseKind(ItemKind.valueOf(kind))
    }

    fun type(text: String) {
        model.type(text)
    }

    /** Looks through one drawer. Each letter is from A to Z. */
    fun chooseLetters(first: String, last: String) {
        model.chooseLetters(Letters(first.single(), last.single()))
    }

    fun forgetLetters() {
        model.chooseLetters(null)
    }

    fun submit() {
        model.submit()
    }

    /** @param index the position in [RecordCatalogView.cards] */
    fun choose(index: Int) {
        model.choose(index)
    }

    /** Chooses the copy of the game in the hand. `null`: none yet. */
    fun chooseCopy(copy: GameCopyView?) {
        model.chooseCopy(copy?.copy)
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

    /** Without [RecordCatalogView.canTryAgain], it does nothing. */
    fun tryAgain() {
        model.tryAgain()
    }

    fun dismissProblem() {
        model.dismissProblem()
    }

    /** Makes a film of a new card for a series, and the other way round. @param kind `FILM` or `SERIES` */
    fun chooseCardKind(kind: String) {
        model.chooseCardKind(ItemKind.valueOf(kind))
    }

    fun writeByHand() {
        model.writeByHand()
    }

    /** Opens the card of an item in the room, to correct it or to read it. */
    fun openCard(itemId: String) {
        model.openCard(itemId)
    }

    /** @param field [RecordFieldView.field] of a field in [RecordCardView.fields] */
    fun typeField(field: String, text: String) {
        model.typeField(RecordField.valueOf(field), text)
    }

    fun finishField(field: String) {
        model.finishField(RecordField.valueOf(field))
    }

    /** The user left a season, a platform, or an addition. */
    fun finishRow(id: Int) {
        model.finishRow(id)
    }

    fun addSeason() {
        model.addSeason()
    }

    fun addSpecials() {
        model.addSpecials()
    }

    /** Writes many seasons at once. @param episodes the number for each season, or `null` */
    fun fillSeasons(count: Int, episodes: Int?) {
        model.fillSeasons(count, episodes)
    }

    /** @param field `NUMBER`, `NAME`, `EPISODES`, or `YEAR` */
    fun typeSeason(id: Int, field: String, text: String) {
        model.typeSeason(id, SeasonField.valueOf(field), text)
    }

    fun removeSeason(id: Int) {
        model.removeSeason(id)
    }

    /** @param platform a value of `GamePlatform`. It comes with its usual case. */
    fun addEdition(platform: String) {
        model.addEdition(GamePlatform.valueOf(platform))
    }

    /** @param caseFamily a value of `GameCase` */
    fun chooseCase(id: Int, caseFamily: String) {
        model.chooseCase(id, GameCase.valueOf(caseFamily))
    }

    fun typePlatformName(id: Int, text: String) {
        model.typePlatformName(id, text)
    }

    fun typePlatformCode(id: Int, text: String) {
        model.typePlatformCode(id, text)
    }

    fun removeEdition(id: Int) {
        model.removeEdition(id)
    }

    /** @param kind `EXPANSION` or `DLC` */
    fun addAddition(kind: String) {
        model.addAddition(GamePartKind.valueOf(kind))
    }

    fun typeAddition(id: Int, text: String) {
        model.typeAddition(id, text)
    }

    fun removeAddition(id: Int) {
        model.removeAddition(id)
    }

    fun cancelManual() {
        model.cancelManual()
    }

    /** @param content the result of `arrayBuffer()` of a `File` */
    fun addCover(content: ArrayBuffer, contentType: String) {
        model.addCover(Int8Array(content).unsafeCast<ByteArray>(), contentType)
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
}

/**
 * See `RecordCatalogState` in `shared/client`.
 *
 * @property kind `FILM`, `SERIES`, or `GAME`
 * @property sourceNote says that the search knows only the own records, or `null`
 */
@JsExport
class RecordCatalogView internal constructor(state: RecordCatalogState) {
    val kind: String = state.kind.name
    val kinds: Array<String> = state.kinds.map { it.name }.toTypedArray()
    val text: String = state.text
    val textProblem: MessageView? = state.textProblem?.let(::MessageView)
    val isBusy: Boolean = state.isBusy
    val cards: Array<RecordResultView> = state.cards.map(::RecordResultView).toTypedArray()
    val sourceNote: MessageView? = state.sourceNote?.let(::MessageView)
    val offersManual: Boolean = state.offersManual
    val manual: RecordCardView? = state.manual?.let(::RecordCardView)
    val inHand: RecordInHandView? = state.inHand?.let(::RecordInHandView)
    val lastPlaced: NewItemView? = state.lastPlaced?.let(::NewItemView)
    val problem: MessageProblemView? = state.problem?.let(::MessageProblemView)
    val canTryAgain: Boolean = state.canTryAgain
}

/** @property owned the place of the item when the room has it, or `null` */
@JsExport
class RecordResultView internal constructor(result: RecordResult) {
    val record: RecordView = RecordView(result.record)
    val owned: OwnedItemView? = result.owned?.let(::OwnedItemView)
}

/**
 * @property rowId the ID of the shelf, or `getCartRowId`, or `getCrateRowId`
 * @property text the place in words
 */
@JsExport
class OwnedItemView internal constructor(owned: OwnedItem) {
    val itemId: String = owned.itemId
    val rowId: String = owned.place.rowId
    val text: MessageView = MessageView(owned.text)
}

/** See `RecordInHand` in `shared/client`. The `itemId` of [face] and of [book] is the ID of the record. */
@JsExport
class RecordInHandView internal constructor(hand: RecordInHand) {
    val record: RecordView = RecordView(hand.record)
    val face: ItemFaceView = ItemFaceView(hand.face)
    val book: BookView? = hand.bookFace?.let(::BookView)
    val owned: OwnedItemView? = hand.owned?.let(::OwnedItemView)
    val editions: Array<GameCopyView> = hand.editions.map { GameCopyView(GameCopy(it)) }.toTypedArray()
    val copy: GameCopyView? = hand.copy?.let(::GameCopyView)
    val isPlacing: Boolean = hand.isPlacing
    val problem: MessageProblemView? = hand.problem?.let(::MessageProblemView)
}

/**
 * See `RecordCard` in `shared/client`.
 *
 * @property fields the fields of the kind, always in the same order: `TITLE`, `ORIGINAL_TITLE`, `LANGUAGE`, `YEAR`, `PEOPLE`, `RUNTIME` for a film,
 * and `PUBLISHERS` for a game
 * @property coverState `NONE`, `UPLOADING`, `READY`, or `FAILED`
 */
@JsExport
class RecordCardView internal constructor(card: RecordCard) {
    val kind: String = card.kind.name
    val recordId: String? = card.recordId
    val itemId: String? = card.itemId
    val isReadOnly: Boolean = card.isReadOnly
    val fields: Array<RecordFieldView> = card.fields.map { (field, value) -> RecordFieldView(field.name, value) }.toTypedArray()
    val people: Array<String> = card.people.toTypedArray()
    val publishers: Array<String> = card.publishers.toTypedArray()
    val seasons: Array<SeasonEntryView> = card.seasons.map(::SeasonEntryView).toTypedArray()
    val editions: Array<EditionEntryView> = card.editions.map(::EditionEntryView).toTypedArray()
    val additions: Array<AdditionEntryView> = card.additions.map(::AdditionEntryView).toTypedArray()
    val coverState: String = when (card.cover) {
        PosterState.None -> "NONE"
        PosterState.Uploading -> "UPLOADING"
        is PosterState.Ready -> "READY"
        is PosterState.Failed -> "FAILED"
    }
    val coverUrl: String? = (card.cover as? PosterState.Ready)?.cover?.coverUrl
    val coverProblem: MessageView? = (card.cover as? PosterState.Failed)?.problem?.let(::MessageView)
    val canRetryCover: Boolean = (card.cover as? PosterState.Failed)?.canRetry == true
    val isSaving: Boolean = card.isSaving
    val problem: MessageProblemView? = card.problem?.let(::MessageProblemView)
}

/** @property problem `null` until the user leaves the field or tries to save */
@JsExport
class RecordFieldView internal constructor(val field: String, value: CardField) {
    val text: String = value.text
    val problem: MessageView? = value.problem?.let(::MessageView)
}

/** @property fields `NUMBER`, `NAME`, `EPISODES`, and `YEAR`, always in this order */
@JsExport
class SeasonEntryView internal constructor(season: SeasonEntry) {
    val id: Int = season.id
    val fields: Array<RecordFieldView> = season.fields.map { (field, value) -> RecordFieldView(field.name, value) }.toTypedArray()
}

/** @property fields `NAME` and `CODE` of a platform that the app doesn't know. For another platform, only a `NAME` with a problem, or nothing. */
@JsExport
class EditionEntryView internal constructor(edition: EditionEntry) {
    val id: Int = edition.id
    val platform: String = edition.platform.name
    val platformTitle: String = edition.platform.title
    val caseFamily: String = edition.case.name
    val fields: Array<RecordFieldView> = edition.fields.map { (field, value) -> RecordFieldView(field.name, value) }.toTypedArray()
}

/** @property kind `EXPANSION` or `DLC` */
@JsExport
class AdditionEntryView internal constructor(addition: AdditionEntry) {
    val id: Int = addition.id
    val kind: String = addition.kind.name
    val name: RecordFieldView = RecordFieldView("NAME", addition.name)
}
