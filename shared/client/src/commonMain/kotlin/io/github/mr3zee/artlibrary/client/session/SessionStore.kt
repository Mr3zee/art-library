package io.github.mr3zee.artlibrary.client.session

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.Invite
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.WatchedGateway
import io.github.mr3zee.artlibrary.client.admin.AdministrationStore
import io.github.mr3zee.artlibrary.client.export.ExportStore
import io.github.mr3zee.artlibrary.client.friends.CopyStore
import io.github.mr3zee.artlibrary.client.friends.FriendsStore
import io.github.mr3zee.artlibrary.client.friends.SharingStore
import io.github.mr3zee.artlibrary.client.friends.VisitStore
import io.github.mr3zee.artlibrary.client.isSessionEnd
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.WingAccess
import io.github.mr3zee.artlibrary.client.library.WingsStore
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlin.time.Clock

/** The wings that have a room in the app. The games have none yet (P-231). */
private val WINGS_WITH_A_ROOM = setOf(Wing.BOOKS, Wing.VIDEO)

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
 * The session of one client, and everything that belongs to it: the libraries, the drafts, the friends, and the visit.
 *
 * All view models must use [api], because it finds the end of the session in the answer to any call. Then the library is
 * empty and the phase is [SessionPhase.SignedOut]. The [drafts] stay for the same account.
 *
 * [setState] is the only code that changes the reader. It empties the [administration] first.
 */
class SessionStore(
    private val gateway: GatewayApi,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    clock: Clock = Clock.System,
) {
    private val scope = CoroutineScope(SupervisorJob() + dispatcher)
    private val mutableState = MutableStateFlow(SessionState())
    val state: StateFlow<SessionState> = mutableState.asStateFlow()

    /** Increases when an account signs in or out. */
    private var number = 0
    private var draftOwner: String? = null

    /** The library can be from another account when it was loaded before the first successful check. */
    private var hasFailedCheck = false

    /**
     * Gets the text of each answer before a view model shows it, so the app can load the fonts for its letters. The answer waits for it. It must not
     * fail.
     */
    var prepareText: suspend (String) -> Unit = {}

    val api: GatewayApi = WatchedGateway(gateway, session = { number }, onSessionEnd = ::expire, verify = ::verify, prepare = ::prepare)

    /** The wing of the room that this device showed last. Its reader has it, but the next account can have other wings. */
    private var expectedWing: Wing? = null

    /** The rooms of the account. */
    val wings = WingsStore(api.wings, onNewWing = ::loadNewRoom)
    private val libraries = Wing.entries.associateWith { wing ->
        LibraryStore(api.library(wing), isExpected = { wing == expectedWing }, access = { accessTo(wing) })
    }

    /** The books, also for the parts of the app that only know books. */
    val library = library(Wing.BOOKS)
    val drafts = Drafts(dispatcher)
    val friends = FriendsStore(api.friends)
    val sharing = SharingStore(api.sharing)
    val export = ExportStore(api.export, dispatcher)
    val visit = VisitStore(api.visits, friends, dispatcher, clock)
    val copies = CopyStore(api, visit, library, dispatcher)
    val administration = AdministrationStore(api, onInstance = ::storeInstance, onForbidden = ::updateAccount)

    fun library(wing: Wing): LibraryStore = libraries.getValue(wing)

    /** The text form of an answer has all names, titles, and notes, but no secret. */
    private suspend fun prepare(answer: Any?) {
        if (answer != null && answer != Unit) prepareText(answer.toString())
    }

    /** The app can ask for the library of a room before the reader opens the room. That load found nothing, so it runs again. */
    private fun loadNewRoom(wing: Wing) {
        val library = library(wing)
        if (library.isUsed) scope.launch { library.load() }
    }

    /** Call it before the first load. The library of [wing] then loads at the same time as the wings of the account. */
    fun expect(wing: Wing) {
        expectedWing = wing
    }

    /**
     * A new account has no wing, and the reader chooses the first one (P-163). With only one room, there is no choice, so this code opens it during the
     * first load.
     */
    private suspend fun accessTo(wing: Wing): WingAccess {
        val (opened, openable) = wings.loaded() ?: return WingAccess.CLOSED
        val only = openable.filter { it in WINGS_WITH_A_ROOM }.singleOrNull()
        if (opened.isEmpty() && only != null) {
            wings.open(only)?.let { throw it }
            return if (wing == only) WingAccess.OPENED_NOW else WingAccess.CLOSED
        }
        return if (wing in opened) WingAccess.OPEN else WingAccess.CLOSED
    }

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
            clearLibraries()
            clearFriends()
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

    /** Waits for the changes that are on their way, then signs out. */
    internal suspend fun signOut() {
        for (library in libraries.values) library.finishChanges()
        api.auth.logout()
        leave(SessionPhase.SignedOut())
        drafts.clear()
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

    /** Puts the letter about a used password link away. */
    internal suspend fun removePasswordLetter() {
        val account = api.auth.removePasswordLetter()
        if ((state.value.phase as? SessionPhase.SignedIn)?.account?.id == account.id) setPhase(SessionPhase.SignedIn(account))
    }

    internal suspend fun changePassword(request: ChangePasswordRequest) {
        api.auth.changePassword(request)
    }

    /**
     * Sets a password with a link. It can be the password of the reader who is signed in here, and then the server ended this session. So the app asks
     * for the session after it.
     */
    internal suspend fun usePasswordLink(request: UsePasswordLinkRequest) {
        api.auth.usePasswordLink(request)
        try {
            check()
        } catch (_: GatewayException) {
            // The password is set. The next call of the app finds the end of the session.
        }
    }

    /** The ledger asks for the open invites again when it opens. */
    internal suspend fun createInvite(): Invite = api.auth.createInvite().also { administration.invites.clear() }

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
            expectedWing = null
            clearLibraries()
            clearFriends()
            drafts.clear()
        }
        val instance = state.value.instance?.copy(hasAccounts = true)
        setState(SessionPhase.SignedIn(account), instance)
        val mustReload = hasFailedCheck
        hasFailedCheck = false
        if (mustReload) {
            wings.clear()
            clearFriends()
        }
        // A reader without books has another room. Before the first view model, nobody knows the room, and most readers have books.
        for (library in libraries.values.filter { it.isUsed }.ifEmpty { listOf(library) }) {
            scope.launch { if (mustReload) library.refresh() else library.load() }
        }
        scope.launch { friends.loadIfUsed() }
        scope.launch { sharing.loadIfUsed() }
    }

    /** Fails without a change when the cookie belongs to another account than the library in the room. */
    private suspend fun verify() {
        val account = (state.value.phase as? SessionPhase.SignedIn)?.account ?: return
        val before = number
        val phase = state.value.phase
        val current = gateway.auth.me().also { prepare(it) }
        if (number != before) throw rejection(401, ApiErrorCode.UNAUTHENTICATED, ClientMessages.problemSignedOut())
        if (current.id == account.id) {
            // Another device or an administrator can change the account. A change of this app during the call is newer.
            if (current != account && state.value.phase === phase) setPhase(SessionPhase.SignedIn(current))
            return
        }
        enter(current)
        throw rejection(409, ApiErrorCode.CONFLICT, ClientMessages.cardOtherReader())
    }

    private fun storeInstance(instance: InstanceInfo) {
        mutableState.value = state.value.copy(instance = instance)
    }

    /** The server refused a call for the role, so the role of the account in the room can be old. */
    private suspend fun updateAccount() {
        try {
            verify()
        } catch (_: GatewayException) {
            // The next call finds the problem again.
        }
    }

    private fun rejection(status: Int, code: ApiErrorCode, reason: Message) =
        GatewayException("The session belongs to another account.", status, ApiError(code, "other session"), reason = reason)

    private fun expire() {
        val phase = state.value.phase
        // Before the first check, a call without a session is normal. The check finds the phase.
        if (phase is SessionPhase.SignedIn) leave(SessionPhase.SignedOut(expired = phase.account))
    }

    private fun leave(phase: SessionPhase) {
        number++
        setPhase(phase)
        clearLibraries()
        clearFriends()
    }

    /** Gets the changes from other devices: new rooms, and the library of each room that the reader opened. */
    internal suspend fun catchUp() {
        wings.catchUp()
        for (library in libraries.values) library.catchUp()
    }

    private fun clearLibraries() {
        export.clear()
        wings.clear()
        for (library in libraries.values) library.clear()
    }

    /** Nothing of the friends stays after the end of a session, also not for the same account. */
    private fun clearFriends() {
        copies.clear()
        visit.clear()
        friends.clear()
        sharing.clear()
    }

    private fun setPhase(phase: SessionPhase) = setState(phase, state.value.instance)

    private fun setState(phase: SessionPhase, instance: InstanceInfo?) {
        // Before the new phase, because the card for the next reader comes with it.
        administration.follow((phase as? SessionPhase.SignedIn)?.account)
        mutableState.value = SessionState(phase, instance)
        administration.loadForViewers()
    }
}
