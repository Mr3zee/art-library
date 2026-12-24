@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.session

import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.Invite
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageProblemView
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.session.ReaderCardState
import io.github.mr3zee.artlibrary.client.session.ReaderCardViewModel
import io.github.mr3zee.artlibrary.client.session.ReaderField
import io.github.mr3zee.artlibrary.client.session.ReaderForm
import io.github.mr3zee.artlibrary.client.session.ReaderFormKind
import io.github.mr3zee.artlibrary.client.session.SessionPhase

@JsExport
@JsName("createReaderCardViewModel")
fun createJsReaderCardViewModel(gateway: JsGateway): JsReaderCardViewModel =
    JsReaderCardViewModel(ReaderCardViewModel(gateway.session))

/** See `ReaderCardViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("ReaderCardViewModel")
class JsReaderCardViewModel internal constructor(private val model: ReaderCardViewModel) :
    JsViewModel<ReaderCardView>(model.toViewSource(::ReaderCardView)) {
    fun checkSession() {
        model.checkSession()
    }

    /** @param kind `SIGN_IN`, `REGISTER`, `DISPLAY_NAME`, or `PASSWORD` */
    fun openForm(kind: String) {
        model.openForm(ReaderFormKind.valueOf(kind))
    }

    fun closeForm() {
        model.closeForm()
    }

    /** @param field [ReaderFieldView.field] of a field in [ReaderFormView.fields] */
    fun type(field: String, text: String) {
        model.type(ReaderField.valueOf(field), text)
    }

    fun finishField(field: String) {
        model.finishField(ReaderField.valueOf(field))
    }

    fun submit() {
        model.submit()
    }

    fun signOut() {
        model.signOut()
    }

    fun createInvite() {
        model.createInvite()
    }

    fun forgetInvite() {
        model.forgetInvite()
    }

    fun dismissProblem() {
        model.dismissProblem()
    }
}

/**
 * See `ReaderCardState` in `shared/client`.
 *
 * @property phase `UNKNOWN`, `FIRST_RUN`, `SIGNED_OUT`, or `SIGNED_IN`
 * @property isExpired the session ended without a sign-out
 * @property account the account of the session, or `null`
 */
@JsExport
class ReaderCardView internal constructor(state: ReaderCardState) {
    val phase: String = when (state.phase) {
        SessionPhase.Unknown -> "UNKNOWN"
        SessionPhase.FirstRun -> "FIRST_RUN"
        is SessionPhase.SignedOut -> "SIGNED_OUT"
        is SessionPhase.SignedIn -> "SIGNED_IN"
    }
    val isExpired: Boolean = (state.phase as? SessionPhase.SignedOut)?.expired != null
    val account: AccountView? = (state.phase as? SessionPhase.SignedIn)?.account?.let(::AccountView)
    val instance: InstanceView? = state.instance?.let(::InstanceView)
    val isBusy: Boolean = state.isBusy
    val form: ReaderFormView? = state.form?.let(::ReaderFormView)
    val registerRefusal: MessageView? = state.registerRefusal?.let(::MessageView)
    val needsInvite: Boolean = state.needsInvite
    val canInvite: Boolean = state.canInvite
    val invite: InviteView? = state.invite?.let(::InviteView)
    val note: MessageView? = state.note?.let(::MessageView)
    val problem: MessageProblemView? = state.problem?.let(::MessageProblemView)
}

/** @property role `MEMBER` or `ADMINISTRATOR` */
@JsExport
class AccountView internal constructor(account: Account) {
    val userName: String = account.userName
    val displayName: String = account.displayName
    val role: String = account.role.name
}

/** @property registrationMode `OPEN`, `INVITE`, or `CLOSED` */
@JsExport
class InstanceView internal constructor(instance: InstanceInfo) {
    val name: String = instance.name
    val registrationMode: String = instance.registrationMode.name
}

/**
 * @property kind `SIGN_IN`, `REGISTER`, `DISPLAY_NAME`, or `PASSWORD`
 * @property fields `USER_NAME`, `PASSWORD`, `DISPLAY_NAME`, `INVITE_CODE`, `CURRENT_PASSWORD`, or `NEW_PASSWORD`, in the
 * order of the card
 */
@JsExport
class ReaderFormView internal constructor(form: ReaderForm) {
    val kind: String = form.kind.name
    val fields: Array<ReaderFieldView> =
        form.fields.map { ReaderFieldView(it.name, form.texts[it].orEmpty(), form.problems[it]?.let(::MessageView)) }.toTypedArray()
    val isSending: Boolean = form.isSending
    val problem: MessageProblemView? = form.problem?.let(::MessageProblemView)
}

/** One line of the card. [problem] is `null` while the text is valid. */
@JsExport
class ReaderFieldView internal constructor(val field: String, val text: String, val problem: MessageView?)

/** @property expiresAtMillis the time for the constructor of `Date` */
@JsExport
class InviteView internal constructor(invite: Invite) {
    val code: String = invite.code
    val expiresAtMillis: Double = invite.expiresAt.toEpochMilliseconds().toDouble()
}
