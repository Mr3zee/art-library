package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.admin.ManagedAccountList
import io.github.mr3zee.artlibrary.api.admin.OpenInviteList
import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.federation.AccountFederation
import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.GatewayException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * The last answer of the server about one part of the administration.
 *
 * @property value never a guess of the app. `null` before the first answer.
 * @property problem the last load failed. Then [value] can be out of date.
 */
data class Answer<out T : Any>(val value: T? = null, val isLoading: Boolean = false, val problem: AdministrationProblem? = null)

/** How a call of the administration ended. */
internal sealed interface Reply<out T> {
    class Done<T>(val value: T) : Reply<T>
    class Failed(val error: GatewayException) : Reply<Nothing>

    /** The reader or the role changed during the call. Nobody may see the answer. */
    data object Late : Reply<Nothing>
}

/**
 * The data of the administration on this device.
 *
 * - It is empty without the role of an administrator, and it sends no call then.
 * - It is empty before the card for the next reader comes: `SessionStore` calls [follow] before each change of the reader on the screen.
 * - It has no password link. Only [PasswordLinkViewModel] has one.
 *
 * This protects nothing. The server checks the role for each call. All code runs on the main thread, as in a view model.
 *
 * @param onInstance gives the last answer to the reader's card, which shows the registration mode too
 * @param onForbidden asks the server for the current role of the account
 */
class AdministrationStore internal constructor(
    private val api: GatewayApi,
    onInstance: (InstanceInfo) -> Unit,
    private val onForbidden: suspend () -> Unit,
) {
    val accounts: Part<ManagedAccountList> = Part { api.accounts.getAccounts() }

    /** Which accounts can have contact with other instances. */
    val contacts: Part<List<AccountFederation>> = Part { api.federation.getAccounts() }
    val settings: Part<FederationSettings> = Part { api.federation.getSettings() }

    /** The invites for new accounts that somebody can still use. They have no code. */
    val invites: Part<OpenInviteList> = Part { api.accounts.getInvites() }

    /** Everybody can read it. It is a part because the administrator changes its registration mode. */
    val instance: Part<InstanceInfo> = Part(onInstance) { api.auth.instance() }

    /** The ID of the reader, or `null` when the reader isn't an administrator. */
    internal var administratorId: String? = null
        private set

    /** For the address of the administrator on the card of the library. */
    internal var administratorName: String? = null
        private set

    /** Increases when the data of a reader goes away. */
    private var visit = 0

    /** The view models on the screen. They have copies of the data. */
    private val viewers = mutableSetOf<AdministrationViewModel<*>>()

    /** @param account the account that the next state of the session has */
    internal fun follow(account: Account?) {
        val administrator = account?.takeIf { it.role == AccountRole.ADMINISTRATOR }
        if (administrator?.id == administratorId) return
        administratorId = administrator?.id
        administratorName = administrator?.userName
        clear()
    }

    /** Loads what the objects on the screen need and don't have yet. */
    internal fun loadForViewers() {
        for (viewer in viewers) viewer.load()
    }

    internal fun add(viewer: AdministrationViewModel<*>) {
        viewers += viewer
    }

    internal fun remove(viewer: AdministrationViewModel<*>) {
        viewers -= viewer
    }

    /** When this function returns, neither the store nor a view model has data of the administration. */
    private fun clear() {
        visit++
        for (part in listOf(accounts, contacts, settings, invites, instance)) part.clear()
        for (viewer in viewers) viewer.forget()
    }

    /** Sends one call. Each call of the administration goes through this function. */
    internal suspend fun <T> ask(call: suspend GatewayApi.() -> T): Reply<T> {
        if (administratorId == null) return Reply.Late
        val visit = visit
        val reply = try {
            Reply.Done(api.call())
        } catch (e: GatewayException) {
            Reply.Failed(e)
        }
        if (visit != this.visit) return Reply.Late
        if (reply is Reply.Failed && reply.error.status == 403) {
            // The role changed on the server.
            clear()
            onForbidden()
            return Reply.Late
        }
        return reply
    }

    /** One answer of the server, and the changes that return it. The calls run one after the other. */
    inner class Part<T : Any> internal constructor(private val onAnswer: (T) -> Unit = {}, private val request: suspend () -> T) {
        private val mutableState = MutableStateFlow(Answer<T>())
        val state: StateFlow<Answer<T>> = mutableState.asStateFlow()
        internal val value: T? get() = state.value.value
        private val turn = Mutex()

        internal suspend fun load() {
            inTurn { if (value == null) reload() }
        }

        internal suspend fun refresh() {
            inTurn { reload() }
        }

        /** Sends a change one time, and stores its answer. After each error, nobody knows the state, so this function loads it again. */
        internal suspend fun change(send: suspend GatewayApi.() -> T): AdministrationProblem? = inTurn {
            when (val reply = ask(send)) {
                is Reply.Done -> {
                    store(reply.value)
                    null
                }

                is Reply.Failed -> {
                    reload()
                    reply.error.toChangeProblem()
                }

                Reply.Late -> null
            }
        }

        /** For a change with another answer than the state. Loads the state after it. */
        internal suspend fun <R> askAndReload(send: suspend GatewayApi.() -> R): Reply<R> = inTurn {
            ask(send).also { if (it != Reply.Late) reload() }
        } ?: Reply.Late

        /**
         * A change also ends without its caller. A change of the reader before the start or before the end of [work] makes the result `null`, so the
         * next reader starts nothing and gets nothing.
         */
        private suspend fun <R> inTurn(work: suspend () -> R?): R? {
            val visit = visit
            fun isSameVisit() = administratorId != null && visit == this@AdministrationStore.visit
            return turn.withLock {
                withContext(NonCancellable) { if (isSameVisit()) work().takeIf { isSameVisit() } else null }
            }
        }

        private suspend fun reload() {
            mutableState.value = state.value.copy(isLoading = true)
            when (val reply = ask { request() }) {
                is Reply.Done -> store(reply.value)
                is Reply.Failed -> mutableState.value = Answer(value, problem = reply.error.toLoadProblem())
                Reply.Late -> Unit
            }
        }

        private fun store(value: T) {
            mutableState.value = Answer(value)
            onAnswer(value)
        }

        internal fun clear() {
            mutableState.value = Answer()
        }
    }
}
