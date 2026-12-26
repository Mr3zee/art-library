package io.github.mr3zee.artlibrary.client.export

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.memory.MemorySeed
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.client.session.SessionPhase
import io.github.mr3zee.artlibrary.client.session.SessionStore
import io.github.mr3zee.artlibrary.client.suite.TestClock
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.minutes
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest

@OptIn(ExperimentalCoroutinesApi::class)
class ExportViewModelTest {
    private val clock = TestClock()
    private val memory = InMemoryGateway(MemorySeed.EMPTY, clock = clock)
    private val gateway = FaultyGateway(memory)

    private class Page(scope: TestScope, gateway: FaultyGateway) {
        val dispatcher = StandardTestDispatcher(scope.testScheduler)
        val session = SessionStore(gateway, dispatcher)
        val model = newModel()

        fun newModel() = ExportViewModel(session.export, dispatcher).also { it.subscribe {} }
    }

    /** Ann is signed in. */
    private fun test(block: suspend TestScope.(Page) -> Unit) = runTest {
        for (name in listOf("bob", "ann")) memory.auth.register(RegisterRequest(name, "correct horse", name))
        val test = Page(this, gateway)
        test.session.check()
        runCurrent()
        block(test)
        test.model.close()
        test.session.export.clear()
    }

    private val ExportViewModel.export get() = state.value.export

    @Test
    fun getsAFile() = test { test ->
        val model = test.model
        assertTrue(model.state.value.withPrivateNotes)
        assertEquals(StoredExport.None, model.export)
        val gate = gateway.stop("export")
        model.start()
        runCurrent()
        assertIs<StoredExport.Running>(model.export)
        // The second start does nothing.
        model.start()
        gate.complete(Unit)
        runCurrent()
        assertEquals(1, gateway.count("export"))
        val file = assertIs<StoredExport.Ready>(model.export)
        assertTrue(file.name.startsWith("art-library-2026-12-22") && file.content.size > 1_000)
        assertNull(model.state.value.problem)

        // The file is there for the next view model, until the user puts it away.
        model.close()
        val next = test.newModel()
        runCurrent()
        assertEquals<StoredExport>(file, next.export)
        next.putAway()
        runCurrent()
        assertEquals(StoredExport.None, next.export)
        assertEquals(0, file.content.size)
    }

    @Test
    fun theTickGoesWithTheRequest() = test { test ->
        val requests = mutableListOf<ExportRequest>()
        val store = ExportStore(
            object : ExportApi {
                override suspend fun export(request: ExportRequest, receive: (ByteArray) -> Unit): String {
                    requests += request
                    receive(ByteArray(2_500_000))
                    return "a.zip"
                }
            },
            test.dispatcher,
        )
        val model = ExportViewModel(store, test.dispatcher)
        model.subscribe {}
        for (included in listOf(false, true)) {
            model.setPrivateNotes(included)
            model.start()
            runCurrent()
        }
        assertEquals(listOf(ExportRequest(privateNotes = false), ExportRequest(privateNotes = true)), requests)
        model.close()
    }

    @Test
    fun showsHowMuchArrived() = test { test ->
        val gate = CompletableDeferred<Unit>()
        val store = ExportStore(
            object : ExportApi {
                override suspend fun export(request: ExportRequest, receive: (ByteArray) -> Unit): String {
                    repeat(3) { receive(ByteArray(900_000)) }
                    gate.await()
                    return "a.zip"
                }
            },
            test.dispatcher,
        )
        store.start(ExportRequest(privateNotes = true))
        runCurrent()
        assertEquals(StoredExport.Running(megabytes = 2), store.state.value)
        gate.complete(Unit)
        runCurrent()
        assertEquals(2_700_000, assertIs<StoredExport.Ready>(store.state.value).content.size)
    }

    @Test
    fun saysWhyThereIsNoFile() = test { test ->
        val problems = mapOf<GatewayException, Pair<ProblemKind, String>>(
            apiError(429, ApiErrorCode.TOO_MANY_REQUESTS) to (ProblemKind.TOO_MANY_REQUESTS to "client.export.pause"),
            apiError(409, ApiErrorCode.EXPORT_TOO_LARGE) to (ProblemKind.REJECTED to "client.export.too-large"),
            apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE) to (ProblemKind.UNAVAILABLE to "client.problem.unavailable"),
            noConnection to (ProblemKind.NO_CONNECTION to "client.problem.no-connection"),
        )
        for ((error, expected) in problems) {
            gateway.reject("export", error)
            test.model.start()
            runCurrent()
            val problem = test.model.state.value.problem
            assertEquals(expected, problem?.kind to problem?.message?.id)
        }
        // The next start removes the problem.
        test.model.start()
        runCurrent()
        assertIs<StoredExport.Ready>(test.model.export)
        assertNull(test.model.state.value.problem)
    }

    @Test
    fun putAwayStopsACopy() = test { test ->
        val gate = gateway.stop("export")
        test.model.start()
        runCurrent()
        test.model.putAway()
        runCurrent()
        gate.complete(Unit)
        runCurrent()
        assertEquals(StoredExport.None, test.model.export)
    }

    /** The file has private notes, and another reader can use the same browser. */
    @Test
    fun theEndOfTheSessionDropsTheFile() = test { test ->
        suspend fun getFile(): StoredExport.Ready {
            clock.advance(1.minutes)
            test.model.start()
            runCurrent()
            return assertIs(test.model.export)
        }

        val first = getFile()
        test.session.signOut()
        runCurrent()
        assertEquals(StoredExport.None, test.model.export)
        assertEquals(0, first.content.size)

        test.session.signIn(LoginRequest("ann", "correct horse"))
        val second = getFile()
        memory.endSession()
        assertFailsWith<GatewayException> { test.session.api.wings.getWings() }
        runCurrent()
        assertIs<SessionPhase.SignedOut>(test.session.state.value.phase)
        assertEquals(StoredExport.None to 0L, test.model.export to second.content.size)

        // Another tab signs in as Bob. The next call finds it.
        test.session.signIn(LoginRequest("ann", "correct horse"))
        val third = getFile()
        memory.auth.login(LoginRequest("bob", "correct horse"))
        assertFailsWith<GatewayException> { test.session.api.wings.getWings() }
        runCurrent()
        assertEquals(StoredExport.None to 0L, test.model.export to third.content.size)
    }

    /** No ID in the call names the account, so only the check protects the user from the data of the other one. */
    @Test
    fun anotherAccountOfTheCookieGivesNoFile() = test { test ->
        memory.auth.login(LoginRequest("bob", "correct horse"))
        test.model.start()
        runCurrent()
        assertEquals(0, gateway.count("export"))
        assertTrue(test.model.export !is StoredExport.Ready)
    }
}
