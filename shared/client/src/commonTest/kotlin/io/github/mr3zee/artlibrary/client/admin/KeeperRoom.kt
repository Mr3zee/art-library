package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.federation.FederationAdminApi
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.memory.MemorySeed
import io.github.mr3zee.artlibrary.client.session.NewPasswordViewModel
import io.github.mr3zee.artlibrary.client.session.SessionPhase
import io.github.mr3zee.artlibrary.client.session.SessionStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlin.time.Clock
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Instant

private const val PASSWORD = "correct horse"

/** Runs a test with the administrator `ann` and the readers `bob` and `cat`. */
internal fun keeperTest(domain: String? = "a.example", body: suspend TestScope.(KeeperRoom) -> Unit) = runTest {
    val room = KeeperRoom(this, domain)
    room.open()
    try {
        body(room)
    } finally {
        room.close()
    }
}

/** The view models of the administration on one device. The clock follows the virtual time of the test. */
@OptIn(ExperimentalCoroutinesApi::class)
internal class KeeperRoom(private val scope: TestScope, domain: String?) {
    val clock = object : Clock {
        override fun now(): Instant = Instant.parse("2026-12-24T10:00:00Z") + scope.currentTime.milliseconds
    }
    val server = InMemoryGateway(MemorySeed.EMPTY, clock = clock, domain = domain)

    /** Changes each answer with the settings, for a state that the in-memory gateway doesn't have. */
    var changeSettings: (FederationSettings) -> FederationSettings = { it }
    val api = FaultyGateway(ChangedSettings(server) { changeSettings(it) })
    val testDispatcher = UnconfinedTestDispatcher(scope.testScheduler)
    val session = SessionStore(api, testDispatcher, clock)
    val store = session.administration
    private val models = mutableListOf<ViewModel<*>>()

    suspend fun open() {
        for (name in listOf("ann", "bob", "cat")) server.auth.register(RegisterRequest(name, PASSWORD, name))
        server.auth.logout()
        signIn("ann")
    }

    suspend fun signIn(name: String) {
        session.signIn(LoginRequest(name, PASSWORD))
        scope.runCurrent()
    }

    suspend fun signOut() {
        session.signOut()
        scope.runCurrent()
    }

    fun close() {
        for (model in models) model.close()
        session.visit.clear()
    }

    /** Everything that the store has. */
    fun allStates(): List<Any?> = listOf(store.accounts, store.contacts, store.settings, store.invites, store.instance).map { it.state.value }

    fun <VM : ViewModel<*>> VM.start(): VM = apply {
        models += this
        subscribe {}
    }

    fun readers() = ReadersViewModel(store, testDispatcher).start()
    fun invites() = OpenInvitesViewModel(store, testDispatcher).start()
    fun links() = PasswordLinkViewModel(store, testDispatcher).start()
    fun box() = SignalBoxViewModel(store, testDispatcher).start()
    fun sign() = NewReadersViewModel(store, testDispatcher).start()
    fun newPassword(address: String) = NewPasswordViewModel(session, address, testDispatcher).start()
    fun key() = BrassKeyViewModel(store, testDispatcher).start()
    fun cabinet() = KeyCabinetViewModel(store, testDispatcher).start()

    fun id(name: String): String = server.state.accounts.getValue(name).account.id

    /** Another administrator changes the role in the database. This app doesn't know it yet. */
    fun setRole(name: String, role: AccountRole) {
        val account = server.state.accounts.getValue(name)
        account.account = account.account.copy(role = role)
    }

    fun isOff(name: String): Boolean = server.state.accounts.getValue(name).isOff
    fun openLink(name: String): String? = server.state.accounts.getValue(name).passwordLink?.first
}

/** Calls [action] in the same moment in which the session gets a new state, as the card in the room does. */
internal fun SessionStore.onEachPhase(action: (SessionPhase) -> Unit): Job {
    val scope = CoroutineScope(Dispatchers.Unconfined)
    return scope.launch { state.collect { action(it.phase) } }
}

private class ChangedSettings(private val api: GatewayApi, private val change: (FederationSettings) -> FederationSettings) : GatewayApi by api {
    override val federation = object : FederationAdminApi by api.federation {
        override suspend fun getSettings() = change(api.federation.getSettings())
        override suspend fun finishKeyRotation(keyId: String) = change(api.federation.getSettings())
    }
}

internal fun ReadersViewModel.strip(name: String): ReaderStrip = state.value.strips.single { it.userName == name }
