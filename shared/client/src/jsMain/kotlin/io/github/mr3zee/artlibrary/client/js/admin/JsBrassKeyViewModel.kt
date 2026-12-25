@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.admin

import io.github.mr3zee.artlibrary.client.admin.BrassKeyState
import io.github.mr3zee.artlibrary.client.admin.BrassKeyViewModel
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.toViewSource

@JsExport
@JsName("createBrassKeyViewModel")
fun createJsBrassKeyViewModel(gateway: JsGateway): JsBrassKeyViewModel = JsBrassKeyViewModel(BrassKeyViewModel(gateway.session.administration))

/** The brass key with its tag. See `BrassKeyViewModel` in `shared/client`. */
@JsExport
@JsName("BrassKeyViewModel")
class JsBrassKeyViewModel internal constructor(private val model: BrassKeyViewModel) :
    JsViewModel<BrassKeyView>(model.toViewSource(::BrassKeyView)) {
    fun refresh() = model.refresh()
}

/**
 * See `BrassKeyState` in `shared/client`.
 *
 * @property proxy `NO_PROBLEM`, `NOT_TRUSTED`, `CLIENT_NOT_NAMED`, or `UNKNOWN`
 * @property tag `KEY_REFUSED`, `NO_KEY_COPY`, `PROXY_PROBLEM`, or `NOTHING`
 */
@JsExport
class BrassKeyView internal constructor(state: BrassKeyState) {
    val isKeyRefused: Boolean = state.isKeyRefused
    val isCopyMissing: Boolean = state.isCopyMissing
    val proxy: String = state.proxy.name
    val tag: String = state.tag.name
}
