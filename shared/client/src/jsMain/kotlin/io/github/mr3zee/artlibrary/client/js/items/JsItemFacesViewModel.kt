@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.items

import io.github.mr3zee.artlibrary.client.items.FilmFace
import io.github.mr3zee.artlibrary.client.items.GameFace
import io.github.mr3zee.artlibrary.client.items.ItemCloth
import io.github.mr3zee.artlibrary.client.items.ItemFace
import io.github.mr3zee.artlibrary.client.items.ItemFacesState
import io.github.mr3zee.artlibrary.client.items.ItemFacesViewModel
import io.github.mr3zee.artlibrary.client.items.SeasonCan
import io.github.mr3zee.artlibrary.client.items.SeriesCase
import io.github.mr3zee.artlibrary.client.items.SeriesFace
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.library.RatingView
import io.github.mr3zee.artlibrary.client.js.toViewSource

/** @param gateway of the room, see `getRoomGateway` */
@JsExport
@JsName("createItemFacesViewModel")
fun createJsItemFacesViewModel(gateway: JsGateway): JsItemFacesViewModel = JsItemFacesViewModel(ItemFacesViewModel(gateway.library))

/** See `ItemFacesViewModel` in `shared/client`. It has no actions. */
@JsExport
@JsName("ItemFacesViewModel")
class JsItemFacesViewModel internal constructor(model: ItemFacesViewModel) :
    JsViewModel<ItemFacesView>(model.toViewSource(ItemFaceViews()::view))

/** Keeps the object of each face that didn't change, so the room draws only the other ones. */
private class ItemFaceViews {
    private var known = emptyMap<String, ItemFaceView>()

    fun view(state: ItemFacesState): ItemFacesView {
        known = state.faces.mapValues { (id, face) -> known[id]?.takeIf { it.face === face } ?: ItemFaceView(face) }
        return ItemFacesView(known)
    }
}

@JsExport
class ItemFacesView internal constructor(private val byId: Map<String, ItemFaceView>) {
    val faces: Array<ItemFaceView> = byId.values.toTypedArray()

    /** Returns `null` for an item that isn't in the room, and for a book. */
    fun faceOf(itemId: String): ItemFaceView? = byId[itemId]
}

/**
 * The outside of one item. See `ItemFace` in `shared/client`. Exactly one of [film], [series], and [game] isn't `null`.
 *
 * @property title `null` when the catalog doesn't have the record
 * @property status the color on the band or on the cloth, or `null` for an item on the cart
 */
@JsExport
class ItemFaceView internal constructor(internal val face: ItemFace) {
    val itemId: String = face.facts.itemId
    val title: String? = face.facts.title
    val originalTitle: String? = face.facts.originalTitle
    val year: Int? = face.facts.year
    val coverUrl: String? = face.facts.cover?.coverUrl
    val smallCoverUrl: String? = face.facts.cover?.smallUrl
    val mediumCoverUrl: String? = face.facts.cover?.mediumUrl
    val status: ItemClothView? = face.facts.status?.let(::ItemClothView)
    val rating: RatingView? = face.facts.rating?.let(::RatingView)
    val isHidden: Boolean = face.facts.isHidden
    val film: FilmFaceView? = (face as? FilmFace)?.let(::FilmFaceView)
    val series: SeriesFaceView? = (face as? SeriesFace)?.let(::SeriesFaceView)
    val game: GameFaceView? = (face as? GameFace)?.let(::GameFaceView)
}

/**
 * @property status the built-in status, for its color in the design, or `null` for a status of the user
 * @property name the name of the built-in status, or `null` for a status of the user, which has [ownName] and [color]
 */
@JsExport
class ItemClothView internal constructor(cloth: ItemCloth) {
    val status: String? = cloth.builtIn?.name
    val name: MessageView? = cloth.name?.let(::MessageView)
    val ownName: String? = cloth.ownName
    val color: String? = cloth.color?.toString()
}

@JsExport
class FilmFaceView internal constructor(face: FilmFace) {
    val runtimeMinutes: Int? = face.runtimeMinutes
}

/** See `SeriesFace` in `shared/client`. The two numbers don't have the specials. */
@JsExport
class SeriesFaceView internal constructor(face: SeriesFace) {
    val seasonCount: Int = face.seasonCount
    val seenCount: Int = face.seenCount
    val cases: Array<SeriesCaseView> = face.cases.map(::SeriesCaseView).toTypedArray()
}

/** See `SeriesCase` in `shared/client`. */
@JsExport
class SeriesCaseView internal constructor(case: SeriesCase) {
    val cans: Array<SeasonCanView> = case.cans.map(::SeasonCanView).toTypedArray()
    val firstSeason: Int? = case.firstSeason
    val lastSeason: Int? = case.lastSeason
    val widthMm: Double = case.widthMm
}

/**
 * @property number 0 for the specials, or `null` for the one can of a series without seasons
 * @property state `NOT_STARTED`, `IN_PROGRESS`, or `FINISHED`
 */
@JsExport
class SeasonCanView internal constructor(can: SeasonCan) {
    val number: Int? = can.number
    val year: Int? = can.year
    val state: String = can.state.name
}

/**
 * See `GameFace` in `shared/client`.
 *
 * @property platformGroup see [GamePlatformView.group]
 * @property caseFamily a value of `GameCase`, or `null` without a main copy
 */
@JsExport
class GameFaceView internal constructor(face: GameFace) {
    val code: String? = face.code
    val platformGroup: String? = face.platform?.name
    val caseFamily: String? = face.case?.name
    val copyCount: Int = face.copyCount
}
