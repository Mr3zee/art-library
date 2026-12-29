@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.items

import io.github.mr3zee.artlibrary.client.items.LightTable
import io.github.mr3zee.artlibrary.client.items.LightTableState
import io.github.mr3zee.artlibrary.client.items.LightTableViewModel
import io.github.mr3zee.artlibrary.client.items.PictureWindow
import io.github.mr3zee.artlibrary.client.items.TablePicture
import io.github.mr3zee.artlibrary.client.items.TableSide
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.ProblemView
import io.github.mr3zee.artlibrary.client.js.library.PicturePartView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import org.khronos.webgl.ArrayBuffer
import org.khronos.webgl.Int8Array

/** @param gateway of the room with the films, see `getRoomGateway` */
@JsExport
@JsName("createLightTableViewModel")
fun createJsLightTableViewModel(gateway: JsGateway): JsLightTableViewModel =
    JsLightTableViewModel(LightTableViewModel(gateway.library, gateway.api.books, gateway.api.records, gateway.session.drafts))

/** See `LightTableViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("LightTableViewModel")
class JsLightTableViewModel internal constructor(private val model: LightTableViewModel) :
    JsViewModel<LightTableStateView>(model.toViewSource(::LightTableStateView)) {
    /** @param frontRatio the width of the picture on the front of a series divided by its height, or `null` when the front has no part of its own */
    fun open(itemId: String, frontRatio: Double?) {
        model.open(itemId, frontRatio)
    }

    fun leave() {
        model.leave()
    }

    /** @param side `POSTER` or `FRONT` */
    fun turnTo(side: String) {
        model.turnTo(TableSide.valueOf(side))
    }

    /** @param x the middle of the window, as a share of the width of the picture. [y] is the same for the height, and [size] is a share of the largest window. */
    fun place(x: Double, y: Double, size: Double) {
        model.place(PictureWindow(x, y, size))
    }

    fun reset() {
        model.reset()
    }

    /** @param width the size in pixels, or `null` when only the server can read it */
    fun addPicture(content: ArrayBuffer, contentType: String, width: Int?, height: Int?) {
        model.addPicture(Int8Array(content).unsafeCast<ByteArray>(), contentType, width, height)
    }

    fun sendAgain() {
        model.sendAgain()
    }

    fun keep() {
        model.keep()
    }
}

/** @property table `null` while no table is there */
@JsExport
class LightTableStateView internal constructor(state: LightTableState) {
    val table: LightTableView? = state.table?.let(::LightTableView)
}

/**
 * See `LightTable` in `shared/client`.
 *
 * @property side `POSTER` or `FRONT`
 */
@JsExport
class LightTableView internal constructor(table: LightTable) {
    val itemId: String = table.itemId
    val title: String = table.title
    val side: String = table.side.name
    val hasSides: Boolean = table.hasSides
    val picture: TablePictureView? = table.picture?.let(::TablePictureView)
    val canReplace: Boolean = table.canReplace
    val isUploading: Boolean = table.isUploading
    val pictureProblem: MessageView? = table.pictureProblem?.let(::MessageView)
    val canSendAgain: Boolean = table.canSendAgain
    val isSaving: Boolean = table.isSaving
    val problem: ProblemView? = table.problem?.let(::ProblemView)
}

/**
 * See `TablePicture` in `shared/client`. All numbers of the window are shares of the picture.
 *
 * @property url `null` for the file of the user that isn't on the server yet
 * @property x the middle of the window. [y] is the same for the height.
 * @property size the share of the largest window. It is at least [least].
 * @property poster the part on the lid now, also while the other side is open. `null` is the part that the room chooses.
 * @property front the same for the front of a standing case
 */
@JsExport
class TablePictureView internal constructor(picture: TablePicture) {
    val url: String? = picture.url
    val width: Int = picture.width
    val height: Int = picture.height
    val x: Double = picture.window.x
    val y: Double = picture.window.y
    val size: Double = picture.window.size
    val least: Double = picture.least
    val left: Double = picture.part.left
    val top: Double = picture.part.top
    val partWidth: Double = picture.part.width
    val partHeight: Double = picture.part.height
    val poster: PicturePartView? = picture.poster?.let(::PicturePartView)
    val front: PicturePartView? = picture.front?.let(::PicturePartView)
    val isChosen: Boolean = picture.isChosen
}
