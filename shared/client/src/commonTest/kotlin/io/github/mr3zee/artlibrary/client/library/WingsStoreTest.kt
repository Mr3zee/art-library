package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.library.Wings
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.memory.MemorySeed
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.client.session.SessionStore
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull

/** The rooms of the reader: `WingsStore`, `WingsViewModel`, and what `SessionStore` does with them. */
@OptIn(ExperimentalCoroutinesApi::class)
class WingsStoreTest {
    private val all = Wing.entries.toSet()

    /** An instance with one new account. */
    private suspend fun newAccount(openWings: Set<Wing> = all) = InMemoryGateway(MemorySeed.EMPTY, openWings = openWings).also {
        it.auth.register(RegisterRequest("ann", "long password", "Ann"))
    }

    /** The calls without the questions about the session and the instance. */
    private fun FaultyGateway.withoutChecks() = calls.filter { it != "me" && it != "instance" }

    private fun TestScope.dispatcher() = UnconfinedTestDispatcher(testScheduler)

    // The session.

    /** The library of the last room doesn't wait for the wings, for the account, or for the instance. */
    @Test
    fun theWingsAndTheFirstLibraryLoadAtTheSameTime() = runTest {
        val api = FaultyGateway(InMemoryGateway(openWings = all))
        val session = SessionStore(api, dispatcher())
        session.expect(Wing.BOOKS)
        val load = api.stop("getLibrary")
        launch(dispatcher()) { session.library.load() }
        assertEquals(setOf("getWings", "getLibrary"), api.calls.toSet())
        session.check()
        assertEquals(1, api.count("me"))
        assertEquals(Wing.entries, session.wings.state.value.wings?.opened)
        assertNull(session.library.state.value.library)
        load.complete(Unit)
        assertNotNull(session.library.state.value.library)

        // Later loads, also of other wings, don't ask for the wings again.
        session.wings.load()
        session.library.refresh()
        session.library(Wing.VIDEO).load()
        assertEquals(1, api.count("getWings"))
        assertEquals(0, api.count("openWing"))
    }

    /** The reader chooses the first room (P-163). Until then, there is nothing to load, and this isn't a failure. */
    @Test
    fun aNewAccountHasNoRoomBeforeTheChoice() = runTest {
        val api = FaultyGateway(newAccount())
        val session = SessionStore(api, dispatcher())
        session.library.load()
        assertEquals(listOf("getWings"), api.withoutChecks())
        assertEquals(StoredLibrary(), session.library.state.value)
        session.wings.open(Wing.VIDEO)
        assertEquals(listOf(Wing.VIDEO), session.wings.state.value.wings?.opened)
        assertEquals(StoredLibrary(), session.library.state.value)
    }

    /** The reader can sign out during the question (P-293). */
    @Test
    fun aSignOutBeforeTheChoiceOpensNoRoomAndTheQuestionComesAgain() = runTest {
        val api = newAccount(setOf(Wing.BOOKS, Wing.VIDEO))
        val session = SessionStore(api, dispatcher())
        repeat(2) {
            session.library.load()
            session.library(Wing.VIDEO).load()
            val wings = session.wings.state.value.wings
            assertEquals(emptyList(), wings?.opened)
            assertEquals(setOf(Wing.BOOKS, Wing.VIDEO), wings?.openable?.toSet())
            session.signOut()
            assertNull(session.wings.state.value.wings)
            session.signIn(LoginRequest("ann", "long password"))
        }
        assertEquals(emptyList(), api.wings.getWings().opened)
    }

    /** The games have no room in the app yet, so they are no choice. */
    @Test
    fun theOnlyRoomOfTheInstanceOpensAtOnce() = runTest {
        for (only in listOf(Wing.BOOKS, Wing.VIDEO)) for (others in listOf(emptySet(), setOf(Wing.GAMES))) {
            val session = SessionStore(newAccount(others + only), dispatcher())
            // The app asks for the books before it knows the rooms.
            session.library.load()
            session.library(only).load()
            assertEquals(listOf(only), session.wings.state.value.wings?.opened)
            assertEquals(only, session.library(only).state.value.library?.wing)
        }
    }

    @Test
    fun aNewAccountWithOnlyTheBooksLoadsThemAtOnce() = runTest {
        val api = FaultyGateway(newAccount(setOf(Wing.BOOKS)))
        val session = SessionStore(api, dispatcher())
        session.library.load()
        // The server answers 404 for a wing that isn't open.
        assertEquals(listOf("getWings", "openWing", "getLibrary"), api.withoutChecks())
        assertEquals(Wings(listOf(Wing.BOOKS), emptyList()), session.wings.state.value.wings)
        assertEquals(1, session.library.state.value.library?.shelves?.size)
    }

    /** The device showed the books of another account last. */
    @Test
    fun theNextAccountDoesNotGetTheLastRoomOfTheDevice() = runTest {
        val api = FaultyGateway(newAccount(setOf(Wing.BOOKS)))
        val session = SessionStore(api, dispatcher())
        session.expect(Wing.BOOKS)
        session.check()
        session.library.load()
        session.signOut()
        api.calls.clear()
        session.register(RegisterRequest("ben", "long password", "Ben"))
        assertNotNull(session.library.state.value.library)
        assertEquals(listOf("getWings", "openWing", "getLibrary"), api.withoutChecks().filter { it in setOf("getWings", "openWing", "getLibrary") })
    }

    /** The app never opens a second wing on its own. */
    @Test
    fun anAccountWithAnotherWingKeepsItsChoice() = runTest {
        val server = newAccount()
        server.wings.openWing(Wing.GAMES)
        val session = SessionStore(FaultyGateway(server), dispatcher())
        session.library.load()
        assertEquals(listOf(Wing.GAMES), server.wings.getWings().opened)
        // Without the wing, the room of the books has nothing to load, and it shows no failure.
        assertEquals(StoredLibrary(), session.library.state.value)
        session.wings.open(Wing.BOOKS)
        session.library.load()
        assertNotNull(session.library.state.value.library)
    }

    /** The app asked for the library before the reader opened the room, as it does behind the choice of the first room. */
    @Test
    fun aRoomThatTheReaderOpensLoadsItsLibrary() = runTest {
        val server = newAccount()
        server.wings.openWing(Wing.BOOKS)
        val api = FaultyGateway(server)
        val session = SessionStore(api, dispatcher())
        session.check()
        val films = session.library(Wing.VIDEO)
        films.load()
        assertEquals(StoredLibrary(), films.state.value)
        api.calls.clear()
        session.wings.open(Wing.VIDEO)
        assertEquals(Wing.VIDEO, films.state.value.library?.wing)

        // Nobody asked for the library of the games.
        session.wings.open(Wing.GAMES)
        assertEquals(StoredLibrary(), session.library(Wing.GAMES).state.value)
        assertEquals(1, api.count("getLibrary"))
    }

    @Test
    fun aFailedCallForTheWingsIsAFailedLoad() = runTest {
        val api = FaultyGateway(newAccount(setOf(Wing.BOOKS)))
        api.reject("openWing", noConnection)
        val session = SessionStore(api, dispatcher())
        session.library.load()
        assertIs<Loading.Failed>(session.library.state.value.loading)
        session.library.load()
        assertNotNull(session.library.state.value.library)
    }

    @Test
    fun theNextAccountDoesNotSeeTheWings() = runTest {
        val api = FaultyGateway(InMemoryGateway(openWings = all))
        val session = SessionStore(api, dispatcher())
        session.check()
        session.library(Wing.VIDEO).load()
        assertNotNull(session.library(Wing.VIDEO).state.value.library)
        val answer = api.stop("getWings")
        val refresh = launch(dispatcher()) { session.wings.refresh() }
        session.signOut()
        answer.complete(Unit)
        refresh.join()
        assertEquals(StoredWings(), session.wings.state.value)
        assertNull(session.library(Wing.VIDEO).state.value.library)
    }

    /** After a sign-in, each room that the app has gets the library of the new account, and the other rooms load nothing. */
    @Test
    fun aSignInLoadsTheRoomsInUse() = runTest {
        val api = FaultyGateway(InMemoryGateway(openWings = all, signedIn = false))
        val session = SessionStore(api, dispatcher())
        session.library(Wing.VIDEO).load()
        assertIs<Loading.Failed>(session.library(Wing.VIDEO).state.value.loading)
        session.signIn(LoginRequest(InMemoryGateway.DEMO_USER_NAME, InMemoryGateway.DEMO_PASSWORD))
        assertNotNull(session.library(Wing.VIDEO).state.value.library)
        assertNull(session.library.state.value.library)
    }

    @Test
    fun eachWingHasItsOwnLibrary() = runTest {
        val session = SessionStore(InMemoryGateway(openWings = all), dispatcher())
        session.check()
        for (wing in Wing.entries) session.library(wing).load()
        val before = Wing.entries.associateWith { session.library(it).state.value.library }
        assertEquals(Wing.entries, before.values.map { it?.wing })
        val films = session.library(Wing.VIDEO)
        val shelves = ShelvesViewModel(films, session.drafts, dispatcher()).apply { subscribe {} }
        shelves.addShelf()
        shelves.typeLabel("Late")
        shelves.commitLabel()
        assertEquals(before[Wing.VIDEO]!!.shelves.size + 1, films.state.value.library?.shelves?.size)
        for (wing in listOf(Wing.BOOKS, Wing.GAMES)) assertEquals(before[wing], session.library(wing).state.value.library)
    }

    // The store.

    @Test
    fun aFailedLoadCanRunAgain() = runTest {
        val api = FaultyGateway(newAccount())
        val store = WingsStore(api.wings)
        api.reject("getWings", noConnection)
        store.load()
        assertIs<Loading.Failed>(store.state.value.loading)
        store.load()
        assertEquals(StoredWings(Wings(emptyList(), Wing.entries), Loading.Done), store.state.value)
    }

    @Test
    fun anUnknownResultLoadsTheWingsAgain() = runTest {
        val api = FaultyGateway(newAccount())
        val store = WingsStore(api.wings)
        api.lose("openWing")
        assertEquals(noConnection, store.open(Wing.VIDEO))
        assertEquals(listOf(Wing.VIDEO), store.state.value.wings?.opened)
    }

    // The view model.

    @Test
    fun opensAndReordersTheRooms() = runTest {
        val server = newAccount()
        val api = FaultyGateway(server)
        val model = WingsViewModel(WingsStore(api.wings), dispatcher()).apply { subscribe {} }
        val state = { model.state.value }
        assertEquals(emptyList<Wing>() to Wing.entries.toList(), state().opened to state().openable)

        val gate = api.stop("openWing")
        model.open(Wing.VIDEO)
        assertEquals(true, state().isBusy)
        // One change at a time.
        model.open(Wing.GAMES)
        gate.complete(Unit)
        assertEquals(false to listOf(Wing.VIDEO), state().isBusy to state().opened)
        model.open(Wing.BOOKS)
        model.reorder(listOf(Wing.BOOKS, Wing.VIDEO))
        assertEquals(listOf(Wing.BOOKS, Wing.VIDEO), state().opened)

        // Another device opened a wing.
        server.wings.openWing(Wing.GAMES)
        model.reorder(listOf(Wing.VIDEO, Wing.BOOKS))
        assertNotNull(state().problem)
        assertEquals(listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES), state().opened)
        model.reorder(listOf(Wing.GAMES, Wing.VIDEO, Wing.BOOKS))
        assertNull(state().problem)

        api.reject("openWing", apiError(404, ApiErrorCode.NOT_FOUND))
        model.open(Wing.VIDEO)
        assertNotNull(state().problem)
        assertEquals(listOf(Wing.GAMES, Wing.VIDEO, Wing.BOOKS), state().opened)
    }

    private suspend fun TestScope.modelOf(api: FaultyGateway, server: InMemoryGateway, vararg wings: Wing): WingsViewModel {
        for (wing in wings) server.wings.openWing(wing)
        return WingsViewModel(WingsStore(api.wings), dispatcher()).apply { subscribe {} }
    }

    @Test
    fun aNewOrderShowsBeforeTheServerAnswers() = runTest {
        val server = newAccount()
        val api = FaultyGateway(server)
        val model = modelOf(api, server, Wing.BOOKS, Wing.VIDEO)
        val gate = api.stop("reorderWings")
        model.reorder(listOf(Wing.VIDEO, Wing.BOOKS))
        assertEquals(listOf(Wing.VIDEO, Wing.BOOKS), model.state.value.order)
        // The rooms themselves change places only when the server has the order.
        assertEquals(listOf(Wing.BOOKS, Wing.VIDEO), model.state.value.opened)
        gate.complete(Unit)
        assertEquals(listOf(Wing.VIDEO, Wing.BOOKS), model.state.value.opened)
        assertEquals(false, model.state.value.isBusy)
    }

    @Test
    fun onlyTheLastOrderWaitsForTheServer() = runTest {
        val server = newAccount()
        val api = FaultyGateway(server)
        val model = modelOf(api, server, *Wing.entries.toTypedArray())
        val gate = api.stop("reorderWings")
        model.reorder(listOf(Wing.VIDEO, Wing.BOOKS, Wing.GAMES))
        model.reorder(listOf(Wing.VIDEO, Wing.GAMES, Wing.BOOKS))
        val last = listOf(Wing.GAMES, Wing.VIDEO, Wing.BOOKS)
        model.reorder(last)
        assertEquals(last, model.state.value.order)
        gate.complete(Unit)
        assertEquals(last, server.wings.getWings().opened)
        assertEquals(last to last, model.state.value.opened to model.state.value.order)
        assertEquals(2, api.count("reorderWings"))
    }

    @Test
    fun aRefusedOrderGoesBack() = runTest {
        val server = newAccount()
        val api = FaultyGateway(server)
        val model = modelOf(api, server, Wing.BOOKS, Wing.VIDEO)
        api.reject("reorderWings", noConnection)
        model.reorder(listOf(Wing.VIDEO, Wing.BOOKS))
        assertEquals(listOf(Wing.BOOKS, Wing.VIDEO), model.state.value.order)
        assertNotNull(model.state.value.problem)
    }

    /** The reader answers the slip of paper: a second try, or nothing. */
    @Test
    fun aRoomThatDidNotOpenCanOpenWithTheSecondTry() = runTest {
        val server = newAccount()
        val api = FaultyGateway(server)
        val model = modelOf(api, server)
        val state = { model.state.value }
        api.reject("openWing", noConnection)
        model.open(Wing.VIDEO)
        assertEquals(emptyList(), state().opened)
        assertNotNull(state().problem)
        assertEquals(true, state().canTryAgain)
        model.tryAgain()
        assertEquals(listOf(Wing.VIDEO), state().opened)
        assertNull(state().problem)
        assertEquals(false, state().canTryAgain)
        // There is nothing to do again.
        model.tryAgain()
        assertEquals(2, api.count("openWing"))

        // A second try can't help when the instance doesn't have the room.
        api.reject("openWing", apiError(404, ApiErrorCode.NOT_FOUND))
        model.open(Wing.BOOKS)
        assertNotNull(state().problem)
        assertEquals(false, state().canTryAgain)
        model.dismissProblem()
        assertNull(state().problem)
    }

    /** The connection ended before the answer, and the server has the room. So there is no failure to show. */
    @Test
    fun aRoomThatOpenedWithoutAnAnswerIsNoFailure() = runTest {
        val server = newAccount()
        val api = FaultyGateway(server)
        val model = modelOf(api, server)
        api.lose("openWing")
        model.open(Wing.VIDEO)
        assertEquals(listOf(Wing.VIDEO), model.state.value.opened)
        assertNull(model.state.value.problem)
    }

    /** The reader opened a room on another device, and then looks at this one again. */
    @Test
    fun aRoomFromAnotherDeviceComesWhenTheReaderLooksAgain() = runTest {
        val server = newAccount()
        server.wings.openWing(Wing.BOOKS)
        val api = FaultyGateway(server)
        val session = SessionStore(api, dispatcher())
        session.check()
        session.wings.load()
        server.wings.openWing(Wing.VIDEO)
        assertEquals(listOf(Wing.BOOKS), session.wings.state.value.wings?.opened)

        // Without an answer, the reader keeps the rooms and sees no problem.
        val calls = api.count("getWings")
        api.reject("getWings", noConnection)
        session.catchUp()
        assertEquals(calls + 1, api.count("getWings"))
        assertEquals(listOf(Wing.BOOKS), session.wings.state.value.wings?.opened)
        assertEquals(Loading.Done, session.wings.state.value.loading)

        session.catchUp()
        assertEquals(listOf(Wing.BOOKS, Wing.VIDEO), session.wings.state.value.wings?.opened)
    }

    /** The order of the reader doesn't know the room that another device opened. */
    @Test
    fun aRoomFromAnotherDeviceEndsTheOrderOfTheReader() = runTest {
        val server = newAccount()
        val api = FaultyGateway(server)
        val model = modelOf(api, server, Wing.BOOKS, Wing.VIDEO)
        server.wings.openWing(Wing.GAMES)
        model.reorder(listOf(Wing.VIDEO, Wing.BOOKS))
        assertEquals(Wing.entries, model.state.value.order)
        assertNotNull(model.state.value.problem)
    }

    /** An order that isn't a new order of the opened rooms never reaches the server. */
    @Test
    fun anOrderWithOtherRoomsDoesNothing() = runTest {
        val server = newAccount()
        val api = FaultyGateway(server)
        val model = modelOf(api, server, Wing.BOOKS, Wing.VIDEO)
        for (wrong in listOf(emptyList(), listOf(Wing.VIDEO), listOf(Wing.VIDEO, Wing.VIDEO), listOf(Wing.VIDEO, Wing.GAMES))) model.reorder(wrong)
        assertEquals(0, api.count("reorderWings"))
        assertEquals(listOf(Wing.BOOKS, Wing.VIDEO), model.state.value.order)
    }
}
