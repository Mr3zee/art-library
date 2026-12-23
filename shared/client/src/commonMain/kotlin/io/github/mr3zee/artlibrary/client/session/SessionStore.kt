package io.github.mr3zee.artlibrary.client.session

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.Invite
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.WatchedGateway
import io.github.mr3zee.artlibrary.client.isSessionEnd
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.UndoStore
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** @property instance `null` until the gateway answers */
data class SessionState(val phase: SessionPhase = SessionPhase.Unknown, val instance: InstanceInfo? = null)

sealed interface SessionPhase {
    /** Nobody asked the gateway yet, or it didn't answer. */
    data object Unknown : SessionPhase

    /** The instance has no accounts. The first one becomes the administrator. */
    data object FirstRun : SessionPhase

    /** @property expired the account whose session ended without a sign-out, or `null` */
    data class SignedOut(val expired: Account? = null) : SessionPhase

    data class SignedIn(val account: Account) : SessionPhase
}

/**
 * The session of one client, and everything that belongs to it: the library, the last removal, and the drafts.
 *
 * All view models must use [api], because it finds the end of the session in the answer to any call. Then the library is
 * empty and the phase is [SessionPhase.SignedOut]. The [drafts] stay for the same account.
 */
class SessionStore(private val gateway: GatewayApi, dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate) {
    private val scope = CoroutineScope(SupervisorJob() + dispatcher)
    private val mutableState = MutableStateFlow(SessionState())
    val state: StateFlow<SessionState> = mutableState.asStateFlow()

    /** Increases when an account signs in or out. */
    private var number = 0
    private var draftOwner: String? = null

    /** The library can be from another account when it was loaded before the first successful check. */
    private var hasFailedCheck = false

    val api: GatewayApi = WatchedGateway(gateway, session = { number }, onSessionEnd = ::expire, verify = ::verify)
    val library = LibraryStore(api.library)
    val undo = UndoStore(library, dispatcher)
    val drafts = Drafts(dispatcher)

    /** Finds the phase. Throws a [GatewayException] when the gateway doesn't answer. */
    internal suspend fun check() {
        val before = number
        val account = try {
            api.auth.me()
        } catch (e: GatewayException) {
            if (!e.isSessionEnd) {
                if (state.value.phase == SessionPhase.Unknown) hasFailedCheck = true
                throw e
            }
            null
        }
        // The answer is old when the user signed in or out while the call ran.
        if (account != null && number == before) enter(account)
        val instance = try {
            api.auth.instance()
        } catch (e: GatewayException) {
            // The reader needs the name and the registration mode only to sign in.
            if (account == null) throw e
            return
        }
        mutableState.value = state.value.copy(instance = instance)
        if (account == null && state.value.phase !is SessionPhase.SignedIn) {
            // Without a session, the first load of the library failed.
            library.clear()
            val signedOut = state.value.phase as? SessionPhase.SignedOut ?: SessionPhase.SignedOut()
            setPhase(if (instance.hasAccounts) signedOut else SessionPhase.FirstRun)
        }
    }

    internal suspend fun signIn(request: LoginRequest) {
        enter(confirm(request.userName) { api.auth.login(request) })
    }

    internal suspend fun register(request: RegisterRequest) {
        enter(confirm(request.userName) { api.auth.register(request) })
    }

    /** After an unknown result, the gateway can have started the session. */
    private suspend fun confirm(userName: String, call: suspend () -> Account): Account =
        try {
            call()
        } catch (e: GatewayException) {
            if (!e.isResultUnknown) throw e
            currentAccount()?.takeIf { it.userName == userName } ?: throw e
        }

    private suspend fun currentAccount(): Account? =
        try {
            api.auth.me()
        } catch (_: GatewayException) {
            null
        }

    /** Sends the removals that the user can still undo, then signs out. */
    internal suspend fun signOut() {
        library.sendAll()
        api.auth.logout()
        leave(SessionPhase.SignedOut())
        drafts.clear()
        undo.forget()
    }

    internal suspend fun changeName(displayName: String) {
        val account = try {
            api.auth.updateProfile(displayName)
        } catch (e: GatewayException) {
            if (!e.isResultUnknown) throw e
            currentAccount()?.takeIf { it.displayName == displayName } ?: throw e
        }
        if (state.value.phase is SessionPhase.SignedIn) setPhase(SessionPhase.SignedIn(account))
    }

    internal suspend fun changePassword(request: ChangePasswordRequest) {
        api.auth.changePassword(request)
    }

    internal suspend fun createInvite(): Invite = api.auth.createInvite()

    private fun enter(account: Account) {
        val current = state.value.phase
        if (current is SessionPhase.SignedIn && current.account.id == account.id) {
            setPhase(SessionPhase.SignedIn(account))
            return
        }
        number++
        // Before the first check, the room can be open already, and its drafts belong to this account.
        val isOtherReader = current is SessionPhase.SignedIn ||
            if (draftOwner == null) current != SessionPhase.Unknown else draftOwner != account.id
        draftOwner = account.id
        if (isOtherReader) {
            library.clear()
            drafts.clear()
            undo.forget()
        }
        val instance = state.value.instance?.copy(hasAccounts = true)
        mutableState.value = SessionState(SessionPhase.SignedIn(account), instance)
        val mustReload = hasFailedCheck
        hasFailedCheck = false
        scope.launch { if (mustReload) library.refresh() else library.load() }
    }

    /** Fails without a change when the cookie belongs to another account than the library in the room. */
    private suspend fun verify() {
        val account = (state.value.phase as? SessionPhase.SignedIn)?.account ?: return
        val before = number
        val current = gateway.auth.me()
        if (number != before) throw rejection(401, ApiErrorCode.UNAUTHENTICATED, Messages.SIGNED_OUT)
        if (current.id == account.id) return
        enter(current)
        throw rejection(409, ApiErrorCode.CONFLICT, Messages.OTHER_READER)
    }

    private fun rejection(status: Int, code: ApiErrorCode, text: String) =
        GatewayException(text, status, ApiError(code, text))

    private fun expire() {
        val phase = state.value.phase
        // Before the first check, a call without a session is normal. The check finds the phase.
        if (phase is SessionPhase.SignedIn) leave(SessionPhase.SignedOut(expired = phase.account))
    }

    private fun leave(phase: SessionPhase) {
        number++
        setPhase(phase)
        library.clear()
    }

    private fun setPhase(phase: SessionPhase) {
        mutableState.value = state.value.copy(phase = phase)
    }
}
