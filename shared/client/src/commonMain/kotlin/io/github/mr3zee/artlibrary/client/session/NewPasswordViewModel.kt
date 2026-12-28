package io.github.mr3zee.artlibrary.client.session

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.toMessage
import io.github.mr3zee.artlibrary.client.toProblem
import io.github.mr3zee.artlibrary.domain.PasswordLink
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.validatePassword
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

enum class NewPasswordStep {
    WRITE,
    SENDING,

    /** The password is set. No session started, so the reader signs in with it. */
    DONE,

    /** The link has no effect. Nobody learns why. */
    REFUSED,
}

/**
 * @property password the text on the card
 * @property problem the reason why the password isn't set, or isn't surely set
 */
data class NewPasswordState(
    val step: NewPasswordStep = NewPasswordStep.WRITE,
    val password: String = "",
    val problem: Message? = null,
) {
    /** Without the password. */
    override fun toString(): String = "NewPasswordState(step=$step, problem=$problem)"
}

/**
 * The card "New password", which a password link opens. It works without a session, and it starts none.
 *
 * The code of the link is a secret. It is only in [link], never in [state], and it goes away after its use.
 *
 * @param address the address that the browser opened, or its part after the `#`
 */
class NewPasswordViewModel(
    private val session: SessionStore,
    address: String,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<NewPasswordState>(NewPasswordState(), dispatcher) {
    private var link: PasswordLink? = PasswordLink.parse(address).valueOrNull()

    /** The answer to a call got lost, so the library can have the new password already. */
    private var isPerhapsSet = false

    init {
        if (link == null) refuse()
    }

    fun type(password: String) {
        if (state.value.step == NewPasswordStep.WRITE) mutableState.value = NewPasswordState(password = password)
    }

    /** Sends the password. A second call during the first one does nothing. */
    fun submit() {
        val link = link ?: return
        val now = state.value
        if (now.step != NewPasswordStep.WRITE) return
        val password = validatePassword(now.password)
        if (password is Validation.Invalid) {
            mutableState.value = now.copy(problem = password.toMessage())
            return
        }
        mutableState.value = now.copy(step = NewPasswordStep.SENDING, problem = null)
        scope.launch {
            try {
                session.usePasswordLink(UsePasswordLinkRequest(link.code, now.password))
                finish(NewPasswordStep.DONE)
            } catch (e: GatewayException) {
                showFailure(now, e)
            }
        }
    }

    private fun showFailure(sent: NewPasswordState, e: GatewayException) {
        isPerhapsSet = isPerhapsSet || e.isResultUnknown
        when {
            e.error?.code == ApiErrorCode.INVALID_PASSWORD_LINK -> refuse()
            e.isResultUnknown -> mutableState.value = sent.copy(problem = ClientMessages.cardPasswordUnconfirmed())
            e.error?.code == ApiErrorCode.TOO_MANY_REQUESTS -> mutableState.value = sent.copy(problem = ClientMessages.cardTooManyAttempts())
            else -> mutableState.value = sent.copy(problem = e.toProblem().message)
        }
    }

    /** The same words for each link without an effect. Only a lost answer of this card changes them, because then its own call can have used the link. */
    private fun refuse() =
        finish(NewPasswordStep.REFUSED, if (isPerhapsSet) ClientMessages.cardLinkPerhapsUsed() else ClientMessages.valuePasswordLinkUsed())

    private fun finish(step: NewPasswordStep, problem: Message? = null) {
        link = null
        mutableState.value = NewPasswordState(step, problem = problem)
    }
}
