package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.admin.ManagedAccount
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlin.time.Instant

/** @property needsTwoSteps the first motion shows what will happen. The other actions are easy to take back, so they need one motion. */
enum class ReaderAction(val needsTwoSteps: Boolean) {
    TURN_OFF(needsTwoSteps = true),
    TURN_ON(needsTwoSteps = false),

    /** For good. Only for an account that is off. */
    DELETE(needsTwoSteps = true),
    ALLOW_OTHER_LIBRARIES(needsTwoSteps = false),
    PAUSE_OTHER_LIBRARIES(needsTwoSteps = false),
}

data class ReaderStep(val readerId: String, val action: ReaderAction)

/**
 * One account in the ledger.
 *
 * @property isOwn the account of the reader. It has no actions.
 * @property isNew the account came after the administrator last looked into the ledger
 * @property linkExpiresAt the end of the open password link, or `null` without one
 * @property hasOtherLibraries `null`: the instance has no domain, or `federation` doesn't answer
 * @property actions what is possible now
 * @property canGetLink `PasswordLinkViewModel.offerLink` is possible now
 */
data class ReaderStrip(
    val id: String,
    val userName: String,
    val displayName: String,
    val createdAt: Instant,
    val state: AccountState,
    val isOwn: Boolean,
    val isNew: Boolean,
    val linkExpiresAt: Instant?,
    val hasOtherLibraries: Boolean?,
    val actions: Set<ReaderAction>,
    val canGetLink: Boolean,
)

/**
 * @property strips in the order of the user names, by the code of each character: `-`, digits, `_`, and then `a` to `z`. Empty before the first answer.
 * @property problem the last load failed. With [strips], they can be out of date.
 * @property unfinishedDeletions the deleted accounts whose data isn't gone everywhere yet
 */
data class ReadersState(
    val strips: List<ReaderStrip> = emptyList(),
    val isLoading: Boolean = false,
    val problem: AdministrationProblem? = null,
    val unfinishedDeletions: Int = 0,
    val step: StepState<ReaderStep> = StepState(),
)

/** The ledger with all readers. It works also when `federation` doesn't answer. */
class ReadersViewModel(
    store: AdministrationStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : AdministrationViewModel<ReadersState>(ReadersState(), store, dispatcher) {
    override val parts = listOf(store.accounts, store.contacts, store.settings)
    private val steps = TwoSteps(scope, onChange = ::show, run = ::send)

    /** The first motion of an action with two steps. An action with one step starts at once. */
    fun act(readerId: String, action: ReaderAction) {
        val step = ReaderStep(readerId, action)
        if (!isPossible(step)) return
        if (action.needsTwoSteps) steps.offer(step) else steps.doAtOnce(step)
    }

    /** The second motion. */
    fun confirm() = steps.confirm()

    /** The way back from the first motion. It also puts the problem away. */
    fun goBack() = steps.goBack()

    /**
     * The administrator shut the ledger, so nobody in the list that it showed is new at the next look. A reader who came after that list stays new.
     * After an error, the marks stay.
     */
    fun markSeen() {
        val listedAt = store.accounts.value?.listedAt ?: return
        scope.launch { val _ = store.accounts.change { accounts.markSeen(listedAt) } }
    }

    private fun isPossible(step: ReaderStep): Boolean =
        state.value.strips.any { it.id == step.readerId && step.action in it.actions }

    private suspend fun send(step: ReaderStep): AdministrationProblem? {
        val id = step.readerId
        return when (step.action) {
            ReaderAction.TURN_OFF -> store.accounts.change { accounts.setState(id, AccountState.OFF) }
            ReaderAction.TURN_ON -> store.accounts.change { accounts.setState(id, AccountState.ACTIVE) }
            ReaderAction.DELETE -> store.accounts.change { accounts.delete(id) }
            ReaderAction.ALLOW_OTHER_LIBRARIES -> store.contacts.change { federation.setAccountEnabled(id, true) }
            ReaderAction.PAUSE_OTHER_LIBRARIES -> store.contacts.change { federation.setAccountEnabled(id, false) }
        }
    }

    override fun show() {
        val answer = store.accounts.state.value
        val strips = answer.value?.accounts.orEmpty().sortedBy { it.userName }.map(::toStrip)
        steps.keepOfferIf { step -> strips.any { it.id == step.readerId && step.action in it.actions } }
        mutableState.value = ReadersState(strips, answer.isLoading, answer.problem, answer.value?.unfinishedDeletions ?: 0, steps.state)
    }

    override fun forgetOwnState() = steps.forget()

    private fun toStrip(account: ManagedAccount): ReaderStrip {
        val isOwn = account.id == store.administratorId
        val hasDomain = store.settings.value?.domain != null
        val hasOtherLibraries = store.contacts.value?.find { it.accountId == account.id }?.enabled.takeIf { hasDomain }
        return ReaderStrip(
            id = account.id,
            userName = account.userName,
            displayName = account.displayName,
            createdAt = account.createdAt,
            state = account.state,
            isOwn = isOwn,
            isNew = account.isNew,
            linkExpiresAt = account.passwordLinkExpiresAt,
            hasOtherLibraries = hasOtherLibraries,
            actions = if (isOwn) emptySet() else actionsOf(account.state, hasOtherLibraries),
            canGetLink = !isOwn && account.state == AccountState.ACTIVE,
        )
    }

    private fun actionsOf(state: AccountState, hasOtherLibraries: Boolean?): Set<ReaderAction> = buildSet {
        when (state) {
            AccountState.ACTIVE -> add(ReaderAction.TURN_OFF)
            AccountState.OFF -> {
                add(ReaderAction.TURN_ON)
                add(ReaderAction.DELETE)
            }
            // The app doesn't know what the state means.
            AccountState.UNKNOWN -> return@buildSet
        }
        when (hasOtherLibraries) {
            true -> add(ReaderAction.PAUSE_OTHER_LIBRARIES)
            false -> add(ReaderAction.ALLOW_OTHER_LIBRARIES)
            null -> Unit
        }
    }
}
