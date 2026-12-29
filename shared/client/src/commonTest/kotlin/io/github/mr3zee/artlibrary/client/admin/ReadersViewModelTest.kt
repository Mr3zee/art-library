package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.client.unreadable
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class ReadersViewModelTest {
    private fun ReadersViewModel.names() = state.value.strips.map { it.userName }

    @Test
    fun showsEachReader() = keeperTest { room ->
        val model = room.readers()
        assertEquals(listOf("ann", "bob", "cat"), model.names())
        assertEquals(listOf(true, false, false), model.state.value.strips.map { it.isOwn })
        assertEquals(setOf(ReaderAction.TURN_OFF, ReaderAction.PAUSE_OTHER_LIBRARIES), model.strip("bob").actions)
        assertTrue(model.strip("bob").canGetLink)
    }

    @Test
    fun theStripsAreInTheOrderOfTheUserNames() = keeperTest { room ->
        for (name in listOf("zoe", "_low", "4th", "-dash", "ben")) room.server.state.createAccount(name, "password", name)
        assertEquals(listOf("-dash", "4th", "_low", "ann", "ben", "bob", "cat", "zoe"), room.readers().names())
    }

    @Test
    fun aReaderIsNewUntilTheLedgerIsShut() = keeperTest { room ->
        val model = room.readers()
        fun new() = model.state.value.strips.filter { it.isNew }.map { it.userName }
        assertEquals(listOf("bob", "cat"), new())
        model.refresh()
        assertEquals(listOf("bob", "cat"), new())
        model.markSeen()
        assertEquals(1, room.api.count("markSeen"))
        assertEquals(emptyList(), new())
    }

    @Test
    fun theOwnAccountHasNoActions() = keeperTest { room ->
        val model = room.readers()
        assertEquals(emptySet(), model.strip("ann").actions)
        assertFalse(model.strip("ann").canGetLink)
        for (action in ReaderAction.entries) {
            model.act(room.id("ann"), action)
            model.confirm()
        }
        assertEquals(StepState(), model.state.value.step)
        for (call in listOf("setState", "delete", "setAccountEnabled")) assertEquals(0, room.api.count(call), call)
    }

    @Test
    fun turnsAnAccountOffAndOn() = keeperTest { room ->
        val model = room.readers()
        val step = ReaderStep(room.id("bob"), ReaderAction.TURN_OFF)
        model.act(step.readerId, step.action)
        assertEquals(step, model.state.value.step.offered)
        assertEquals(0, room.api.count("setState"))

        val gate = room.api.stop("setState")
        model.confirm()
        model.confirm()
        // No guess: the strip has the state of the server until the answer comes.
        assertEquals(step to AccountState.ACTIVE, model.state.value.step.running to model.strip("bob").state)
        gate.complete(Unit)
        assertEquals(1, room.api.count("setState"))
        assertEquals(AccountState.OFF, model.strip("bob").state)
        assertFalse(model.strip("bob").canGetLink)

        model.act(room.id("bob"), ReaderAction.TURN_ON)
        assertEquals(AccountState.ACTIVE, model.strip("bob").state)
        assertFalse(room.isOff("bob"))
    }

    @Test
    fun deletesOnlyAnAccountThatIsOff() = keeperTest { room ->
        val model = room.readers()
        val bob = room.id("bob")
        model.act(bob, ReaderAction.DELETE)
        model.confirm()
        assertEquals(0, room.api.count("delete"))

        model.act(bob, ReaderAction.TURN_OFF)
        model.confirm()
        model.act(bob, ReaderAction.DELETE)
        model.goBack()
        model.confirm()
        assertEquals(0, room.api.count("delete"))
        model.act(bob, ReaderAction.DELETE)
        model.confirm()
        assertEquals(listOf("ann", "cat"), model.names())
    }

    /** Another tab turned the account on. The words of the first motion aren't true any more. */
    @Test
    fun anOldFirstMotionGoesAway() = keeperTest { room ->
        val model = room.readers()
        val bob = room.id("bob")
        model.act(bob, ReaderAction.TURN_OFF)
        model.confirm()
        model.act(bob, ReaderAction.DELETE)
        room.server.accounts.setState(bob, AccountState.ACTIVE)
        model.refresh()
        assertEquals(StepState(), model.state.value.step)
        model.confirm()
        assertEquals(0, room.api.count("delete"))
    }

    /** The server refuses it, and the ledger shows the state of the server. */
    @Test
    fun aRefusedDeletionLoadsTheLedgerAgain() = keeperTest { room ->
        val model = room.readers()
        val bob = room.id("bob")
        model.act(bob, ReaderAction.TURN_OFF)
        model.confirm()
        room.server.accounts.setState(bob, AccountState.ACTIVE)
        model.act(bob, ReaderAction.DELETE)
        model.confirm()
        assertEquals(AdministrationProblem(ProblemKind.REJECTED, ApiErrorCode.CONFLICT, ApiErrorReason.ACCOUNT_IS_ACTIVE), model.state.value.step.problem)
        assertEquals(AccountState.ACTIVE, model.strip("bob").state)
    }

    @Test
    fun aDeletionWithoutAnAnswerIsNeverSentAgain() = keeperTest { room ->
        val model = room.readers()
        val bob = room.id("bob")
        model.act(bob, ReaderAction.TURN_OFF)
        model.confirm()
        for (error in listOf(noConnection, unreadable, apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))) {
            room.api.reject("delete", error)
            val before = room.api.count("delete")
            model.act(bob, ReaderAction.DELETE)
            model.confirm()
            model.confirm()
            assertEquals(before + 1, room.api.count("delete"))
            assertEquals(ProblemKind.UNCONFIRMED, model.state.value.step.problem?.kind)
            assertEquals(ReaderStep(bob, ReaderAction.DELETE), model.state.value.step.failed)
            assertEquals(listOf("ann", "bob", "cat"), model.names())
        }
        // The deletion worked, and only its answer is lost.
        room.api.lose("delete")
        model.act(bob, ReaderAction.DELETE)
        model.confirm()
        assertEquals(ProblemKind.UNCONFIRMED, model.state.value.step.problem?.kind)
        assertEquals(listOf("ann", "cat"), model.names())
        model.goBack()
        assertEquals(StepState(), model.state.value.step)
    }

    @Test
    fun eachErrorHasAReason() = keeperTest { room ->
        val model = room.readers()
        val errors = mapOf(
            apiError(400, ApiErrorCode.BAD_REQUEST) to ProblemKind.REJECTED,
            apiError(404, ApiErrorCode.NOT_FOUND) to ProblemKind.NOT_FOUND,
            apiError(409, ApiErrorCode.CONFLICT) to ProblemKind.REJECTED,
            apiError(429, ApiErrorCode.TOO_MANY_REQUESTS) to ProblemKind.TOO_MANY_REQUESTS,
            apiError(500, ApiErrorCode.INTERNAL) to ProblemKind.UNCONFIRMED,
        )
        for ((error, kind) in errors) {
            room.api.reject("setState", error)
            val loads = room.api.count("getAccounts")
            model.act(room.id("bob"), ReaderAction.TURN_OFF)
            model.confirm()
            assertEquals(AdministrationProblem(kind, error.error?.code), model.state.value.step.problem)
            assertEquals(loads + 1, room.api.count("getAccounts"))
            assertFalse(room.isOff("bob"))
        }
    }

    @Test
    fun changesTheContactWithOtherLibraries() = keeperTest { room ->
        val model = room.readers()
        assertEquals(true, model.strip("bob").hasOtherLibraries)
        model.act(room.id("bob"), ReaderAction.PAUSE_OTHER_LIBRARIES)
        assertEquals(false, model.strip("bob").hasOtherLibraries)
        assertTrue(ReaderAction.ALLOW_OTHER_LIBRARIES in model.strip("bob").actions)
        model.act(room.id("bob"), ReaderAction.ALLOW_OTHER_LIBRARIES)
        assertEquals(true, model.strip("bob").hasOtherLibraries)
        assertEquals(true, model.strip("cat").hasOtherLibraries)
    }

    @Test
    fun withoutADomainThereAreNoOtherLibraries() = keeperTest(domain = null) { room ->
        val model = room.readers()
        assertEquals(listOf(null, null, null), model.state.value.strips.map { it.hasOtherLibraries })
        assertEquals(setOf(ReaderAction.TURN_OFF), model.strip("bob").actions)
    }

    /** `federation` doesn't answer. */
    @Test
    fun theLedgerWorksWithoutTheContactService() = keeperTest { room ->
        for (call in listOf("getSettings", "getContacts")) room.api.reject(call, apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        val model = room.readers()
        assertEquals(null, model.strip("bob").hasOtherLibraries)
        assertEquals(null, model.state.value.problem)
        model.act(room.id("bob"), ReaderAction.TURN_OFF)
        model.confirm()
        assertTrue(room.isOff("bob"))
    }

    @Test
    fun aFailedLoadHasAReason() = keeperTest { room ->
        room.api.reject("getAccounts", noConnection)
        val model = room.readers()
        assertEquals(emptyList(), model.names())
        assertEquals(ProblemKind.NO_CONNECTION, model.state.value.problem?.kind)
        model.refresh()
        assertEquals(null, model.state.value.problem)
        assertEquals(3, model.names().size)
        room.api.reject("getAccounts", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        model.refresh()
        assertEquals(ProblemKind.UNAVAILABLE to 3, assertNotNull(model.state.value.problem).kind to model.names().size)
    }

    @Test
    fun aMemberSeesNothingAndSendsNothing() = keeperTest { room ->
        room.signOut()
        room.signIn("bob")
        val calls = room.api.calls.size
        val model = room.readers()
        model.refresh()
        model.act(room.id("cat"), ReaderAction.TURN_OFF)
        model.confirm()
        assertEquals(ReadersState(), model.state.value)
        assertEquals(calls, room.api.calls.size)
    }

    @Test
    fun aSecondAdministratorIsAStripWithActions() = keeperTest { room ->
        room.setRole("cat", AccountRole.ADMINISTRATOR)
        assertTrue(ReaderAction.TURN_OFF in room.readers().strip("cat").actions)
    }
}
