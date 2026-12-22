@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.library

import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.library.OpenBookState
import io.github.mr3zee.artlibrary.client.library.OpenBookViewModel

@JsExport
@JsName("createOpenBookViewModel")
fun createJsOpenBookViewModel(gateway: JsGateway): JsOpenBookViewModel =
    JsOpenBookViewModel(OpenBookViewModel(gateway.library))

@JsExport
@JsName("OpenBookViewModel")
class JsOpenBookViewModel internal constructor(private val model: OpenBookViewModel) :
    JsViewModel<OpenBookView>(model.toViewSource(::OpenBookView)) {
    fun pullOut(itemId: String) {
        model.pullOut(itemId)
    }

    fun putBack() {
        model.putBack()
    }
}

/** @property book the book that the user pulled out, or `null` */
@JsExport
class OpenBookView internal constructor(state: OpenBookState) {
    val book: BookView? = state.book?.let(::BookView)
}
