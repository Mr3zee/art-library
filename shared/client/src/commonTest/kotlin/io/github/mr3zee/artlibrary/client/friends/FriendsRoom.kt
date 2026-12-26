package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.memory.DemoFriends
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.session.ReaderCardViewModel
import io.github.mr3zee.artlibrary.client.session.SessionStore
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.time.Clock
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Instant
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest

internal const val ME = InMemoryGateway.DEMO_USER_NAME
internal const val KIM = "kim@b.example"

/** Runs a test with a room, and closes the room at the end: `runTest` waits for all timers, and the timers of a room have no end. */
internal fun roomTest(
    demoFriends: DemoFriends = DemoFriends.NONE,
    friendCount: Int = 0,
    openWings: Set<Wing> = setOf(Wing.BOOKS),
    body: suspend TestScope.(FriendsRoom) -> Unit,
) = runTest {
    val room = FriendsRoom(this, demoFriends, friendCount, openWings)
    try {
        body(room)
    } finally {
        room.close()
    }
}

/** The view models of one signed-in reader. The clock follows the virtual time of the test. */
@OptIn(ExperimentalCoroutinesApi::class)
internal class FriendsRoom(
    private val scope: TestScope, demoFriends: DemoFriends = DemoFriends.NONE, friendCount: Int = 0, openWings: Set<Wing> = setOf(Wing.BOOKS),
) {
    val clock = object : Clock {
        override fun now(): Instant = Instant.parse("2026-12-24T10:00:00Z") + scope.currentTime.milliseconds
    }
    val server = InMemoryGateway(domain = "a.example", clock = clock, demoFriends = demoFriends, friendCount = friendCount, openWings = openWings)
    val others get() = server.otherInstances
    val api = FaultyGateway(server)
    val dispatcher = UnconfinedTestDispatcher(scope.testScheduler)
    val session = SessionStore(api, dispatcher, clock)
    private val models = mutableListOf<ViewModel<*>>()
    val reader = ReaderCardViewModel(session, dispatcher).start()

    fun <VM : ViewModel<*>> VM.start(): VM = apply {
        models += this
        subscribe {}
    }

    /** Ends the timers. */
    fun close() {
        for (model in models) model.close()
        session.visit.clear()
    }

    fun friends() = FriendsViewModel(session.friends, dispatcher, "https://a.example").start()
    fun invites() = InvitesViewModel(session.friends, dispatcher, clock).start()
    fun letters() = LettersViewModel(session, dispatcher, clock).start()
    fun sharing() = SharingViewModel(session.sharing, session.wings, session::library, session.api.sharing, dispatcher).start()
    fun visit() = VisitViewModel(session.visit, dispatcher).start()
    fun copies() = CopyViewModel(session.copies, session.library, dispatcher).start()

    suspend fun saved(): Friends = server.friends.getFriends()

    /** Makes a friend on the other instance, and returns the ID of the friend. */
    suspend fun befriend(address: String = KIM): String {
        server.friends.sendRequest(address)
        others.acceptRequest(address, ME)
        session.friends.refresh()
        return idOf(address)
    }

    suspend fun idOf(address: String): String = saved().friends.single { it.address == address }.id

    /** The session of the reader ends at the server, and the app finds it with its next call. */
    suspend fun expire() {
        server.auth.logout()
        session.friends.refresh()
        scope.runCurrent()
    }

    suspend fun signInAs(userName: String = ME) {
        session.signIn(LoginRequest(userName, InMemoryGateway.DEMO_PASSWORD))
        scope.runCurrent()
    }

    suspend fun registerOther(userName: String = "other") {
        session.register(RegisterRequest(userName, "long password", "Other"))
        scope.runCurrent()
    }
}
