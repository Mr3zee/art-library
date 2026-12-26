@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.admin

import io.github.mr3zee.artlibrary.client.admin.LinkStep
import io.github.mr3zee.artlibrary.client.admin.PasswordLinkState
import io.github.mr3zee.artlibrary.client.admin.PasswordLinkViewModel
import io.github.mr3zee.artlibrary.client.admin.WrittenLink
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.friends.toMillis
import io.github.mr3zee.artlibrary.client.js.toViewSource

@JsExport
@JsName("createPasswordLinkViewModel")
fun createJsPasswordLinkViewModel(gateway: JsGateway): JsPasswordLinkViewModel =
    JsPasswordLinkViewModel(PasswordLinkViewModel(gateway.session.administration))

/** The sealed envelope. See `PasswordLinkViewModel` in `shared/client` for the rules of the actions and of the link. */
@JsExport
@JsName("PasswordLinkViewModel")
class JsPasswordLinkViewModel internal constructor(private val model: PasswordLinkViewModel) :
    JsViewModel<PasswordLinkView>(model.toViewSource(::PasswordLinkView)) {
    fun offerLink(readerId: String) = model.offerLink(readerId)

    fun offerCancel(readerId: String) = model.offerCancel(readerId)

    fun confirm() = model.confirm()

    fun goBack() = model.goBack()

    fun markCopied() = model.markCopied()

    fun closeSheet() = model.closeSheet()
}

/** See `PasswordLinkState` in `shared/client`. @property sheet has the secret link, or `null` when no sheet is open */
@JsExport
class PasswordLinkView internal constructor(state: PasswordLinkState) {
    val step: StepView<LinkStepView> = state.step.toView(::LinkStepView)
    val replacesLink: Boolean = state.replacesLink
    val sheet: WrittenLinkView? = state.sheet?.let(::WrittenLinkView)
}

/** @property action `WRITE` or `CANCEL` */
@JsExport
class LinkStepView internal constructor(step: LinkStep) {
    val readerId: String = step.readerId
    val action: String = step.action.name
}

/** See `WrittenLink` in `shared/client`. @property link a secret. Never put it in a log, a test hook, an announcement, or the storage of the browser. */
@JsExport
class WrittenLinkView internal constructor(sheet: WrittenLink) {
    val readerId: String = sheet.readerId
    val link: String = sheet.link
    val expiresAtMillis: Double = sheet.expiresAt.toMillis()
    val isCopied: Boolean = sheet.isCopied
    val isCloseRefused: Boolean = sheet.isCloseRefused
}
