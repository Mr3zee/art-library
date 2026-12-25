package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.admin.ManagedAccount
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlin.time.Instant

enum class LinkAction {
    WRITE,

    /** The open link stops working. */
    CANCEL,
}

data class LinkStep(val readerId: String, val action: LinkAction)

/**
 * The sheet with a new link. The [link] is a secret: its holder can read everything of the reader.
 *
 * @property isCopied the user copied the link at least one time
 * @property isCloseRefused the user wanted to close the sheet without a copy. The next [PasswordLinkViewModel.closeSheet] closes it.
 */
data class WrittenLink(
    val readerId: String,
    val link: String,
    val expiresAt: Instant,
    val isCopied: Boolean = false,
    val isCloseRefused: Boolean = false,
) {
    /** Without the link, so no log and no error can have it. */
    override fun toString(): String = "WrittenLink(readerId=$readerId, expiresAt=$expiresAt)"
}

/**
 * @property replacesLink the reader of the offered step has an open link, and a new one replaces it
 * @property sheet `null` when no sheet is open
 */
data class PasswordLinkState(
    val step: StepState<LinkStep> = StepState(),
    val replacesLink: Boolean = false,
    val sheet: WrittenLink? = null,
)

/**
 * The sealed envelope: a link that sets a new password for a reader.
 *
 * **This is the only file of the app that keeps a link.** The link is in [state] while the sheet is open, and nowhere else. It goes away when the
 * sheet closes, at a sign-out, at a change of the reader or the role, and when the UI removes this object. The server can't show it again.
 */
class PasswordLinkViewModel(
    store: AdministrationStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : AdministrationViewModel<PasswordLinkState>(PasswordLinkState(), store, dispatcher) {
    override val parts = listOf(store.accounts)
    private val steps = TwoSteps(scope, onChange = ::show, run = ::send)
    private var sheet: WrittenLink? = null

    /** The first motion: the sheet is blank, and no link exists yet. Not for the own account, and only for an active one. */
    fun offerLink(readerId: String) = offer(LinkStep(readerId, LinkAction.WRITE))

    /** The first motion to cancel the open link. */
    fun offerCancel(readerId: String) = offer(LinkStep(readerId, LinkAction.CANCEL))

    private fun offer(step: LinkStep) {
        if (sheet == null && isPossible(step)) steps.offer(step)
    }

    /** The second motion. */
    fun confirm() = steps.confirm()

    /** The way back from the first motion. It also puts the problem away. */
    fun goBack() = steps.goBack()

    /** The app copied the link, or the user did it by hand. */
    fun markCopied() {
        sheet = sheet?.copy(isCopied = true, isCloseRefused = false)
        show()
    }

    /** Closes the sheet and forgets the link. Without a copy, the first call only says so, because nobody can read the link again. */
    fun closeSheet() {
        val open = sheet ?: return
        sheet = if (open.isCopied || open.isCloseRefused) null else open.copy(isCloseRefused = true)
        show()
    }

    private fun isPossible(step: LinkStep): Boolean {
        val account = find(step.readerId) ?: return false
        if (account.id == store.administratorId) return false
        return when (step.action) {
            LinkAction.WRITE -> account.state == AccountState.ACTIVE
            LinkAction.CANCEL -> account.passwordLinkExpiresAt != null
        }
    }

    private fun find(readerId: String): ManagedAccount? = store.accounts.value?.accounts?.find { it.id == readerId }

    private suspend fun send(step: LinkStep): AdministrationProblem? = when (step.action) {
        LinkAction.WRITE -> write(step.readerId)
        LinkAction.CANCEL -> store.accounts.change { accounts.cancelPasswordLink(step.readerId) }
    }

    private suspend fun write(readerId: String): AdministrationProblem? =
        when (val reply = store.accounts.askAndReload { accounts.createPasswordLink(readerId) }) {
            is Reply.Done -> {
                // The change also ends when the UI removed this object. Then nobody can close the sheet.
                if (scope.isActive) sheet = WrittenLink(readerId, reply.value.link, reply.value.expiresAt)
                null
            }

            is Reply.Failed -> reply.error.toChangeProblem()
            Reply.Late -> null
        }

    override fun show() {
        steps.keepOfferIf(::isPossible)
        val offered = steps.state.offered
        val replacesLink = offered?.action == LinkAction.WRITE && find(offered.readerId)?.passwordLinkExpiresAt != null
        mutableState.value = PasswordLinkState(steps.state, replacesLink, sheet)
    }

    override fun forgetOwnState() {
        steps.forget()
        sheet = null
    }
}
