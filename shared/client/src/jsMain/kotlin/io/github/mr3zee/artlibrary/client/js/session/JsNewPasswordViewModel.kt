@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.session

import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.session.NewPasswordState
import io.github.mr3zee.artlibrary.client.session.NewPasswordViewModel

/** @param address the part of a password link after the `#`. It is a secret, so the caller must not keep it. */
@JsExport
@JsName("createNewPasswordViewModel")
fun createJsNewPasswordViewModel(gateway: JsGateway, address: String): JsNewPasswordViewModel =
    JsNewPasswordViewModel(NewPasswordViewModel(gateway.session, address))

/** The card "New password" at the front desk. See `NewPasswordViewModel` in `shared/client`. */
@JsExport
@JsName("NewPasswordViewModel")
class JsNewPasswordViewModel internal constructor(private val model: NewPasswordViewModel) :
    JsViewModel<NewPasswordView>(model.toViewSource(::NewPasswordView)) {
    fun type(password: String) = model.type(password)

    fun submit() = model.submit()
}

/** @property step `WRITE`, `SENDING`, `DONE`, or `REFUSED` */
@JsExport
class NewPasswordView internal constructor(state: NewPasswordState) {
    val step: String = state.step.name
    val password: String = state.password
    val problem: MessageView? = state.problem?.let(::MessageView)
}
