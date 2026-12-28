package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.federation.SelfTestCheck
import io.github.mr3zee.artlibrary.api.federation.SelfTestOutcome
import io.github.mr3zee.artlibrary.api.federation.SelfTestReason
import io.github.mr3zee.artlibrary.api.federation.SelfTestReport
import io.github.mr3zee.artlibrary.api.federation.SelfTestResult
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.memory.MemorySeed
import io.github.mr3zee.artlibrary.client.noConnection
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SignalBoxViewModelTest {
    private fun SignalBoxViewModel.lights() = state.value.test.lamps.map { it.light }.toSet()

    private fun SignalBoxViewModel.move(mode: FederationMode) {
        offerMode(mode)
        confirmMode()
    }

    @Test
    fun theLeverNeedsTwoMotions() = keeperTest { room ->
        val model = room.box()
        assertEquals(FederationMode.OPEN, model.state.value.settings?.mode)
        model.offerMode(FederationMode.OPEN)
        model.offerMode(FederationMode.UNKNOWN)
        assertEquals(StepState(), model.state.value.lever)

        model.offerMode(FederationMode.OFF)
        assertEquals(StepState(offered = FederationMode.OFF), model.state.value.lever)
        model.leaveMode()
        model.confirmMode()
        assertEquals(0, room.api.count("setMode"))

        val gate = room.api.stop("setMode")
        model.move(FederationMode.OFF)
        model.confirmMode()
        assertEquals(FederationMode.OFF to FederationMode.OPEN, model.state.value.lever.running to model.state.value.settings?.mode)
        gate.complete(Unit)
        assertEquals(StepState<FederationMode>() to FederationMode.OFF, model.state.value.lever to model.state.value.settings?.mode)
        assertEquals(1, room.api.count("setMode"))
    }

    @Test
    fun aFailureOfTheLeverShowsTheModeOfTheServer() = keeperTest { room ->
        val model = room.box()
        room.api.lose("setMode", noConnection)
        model.move(FederationMode.ALLOWLIST)
        assertEquals(ProblemKind.UNCONFIRMED, model.state.value.lever.problem?.kind)
        assertEquals(FederationMode.ALLOWLIST, model.state.value.settings?.mode)
        room.api.reject("setMode", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        model.move(FederationMode.OFF)
        assertEquals(FederationMode.OFF, model.state.value.lever.failed)
        assertEquals(FederationMode.ALLOWLIST, model.state.value.settings?.mode)
        model.leaveMode()
        assertEquals(StepState(), model.state.value.lever)
    }

    @Test
    fun withoutADomainNothingMoves() = keeperTest(domain = null) { room ->
        val model = room.box()
        val state = model.state.value
        assertEquals(false to null, state.hasDomain to state.problem)
        assertNull(state.domainSteps)
        model.move(FederationMode.OPEN)
        model.runTest()
        assertEquals(0, room.api.count("setMode") + room.api.count("runSelfTest"))
    }

    @Test
    fun changesTheLists() = keeperTest { room ->
        val model = room.box()
        model.addRule(RuleList.BLOCK, "*.b.example")
        model.addRule(RuleList.ALLOW, "c.example")
        assertEquals(listOf("*.b.example"), model.state.value.blocked.map { it.pattern })
        assertEquals(listOf("c.example"), model.state.value.allowed.map { it.pattern })
        model.removeRule(model.state.value.blocked.single().id)
        assertEquals(emptyList(), model.state.value.blocked)

        model.addRule(RuleList.BLOCK, "no domain")
        val bad = AdministrationProblem(ProblemKind.REJECTED, ApiErrorCode.BAD_REQUEST, ApiErrorReason.WRONG_FORMAT)
        assertEquals(StepState(failed = ListChange.Add(RuleList.BLOCK, "no domain"), problem = bad), model.state.value.lists)
        model.putListProblemAway()
        assertEquals(StepState(), model.state.value.lists)
        // Another tab removed the entry.
        val rule = model.state.value.allowed.single().id
        room.server.federation.removeRule(rule)
        model.removeRule(rule)
        assertEquals(ProblemKind.NOT_FOUND, model.state.value.lists.problem?.kind)
        assertEquals(emptyList(), model.state.value.allowed)
    }

    @Test
    fun onlyOkIsASuccess() {
        assertEquals(listOf(SelfTestOutcome.OK), SelfTestOutcome.entries.filter { lightOf(it) == LampLight.GREEN })
        val dark = SelfTestOutcome.entries.filter { lightOf(it) == LampLight.DARK }
        assertEquals(listOf(SelfTestOutcome.UNKNOWN, SelfTestOutcome.NOT_CHECKED, SelfTestOutcome.PRIVATE_ADDRESS), dark)
        assertEquals(LampLight.DARK, lightOf(null))
    }

    /** A check that this app doesn't know has no lamp, and a check without a result stays dark. */
    @Test
    fun hasOneLampForEachKnownCheck() {
        val report = SelfTestReport(
            listOf(SelfTestResult(SelfTestCheck.UNKNOWN, SelfTestOutcome.FAILED), SelfTestResult(SelfTestCheck.CLOCK, SelfTestOutcome.OK)), "",
        )
        val lamps = lampsOf(report)
        assertEquals(SelfTestCheck.entries - SelfTestCheck.UNKNOWN, lamps.map { it.check })
        assertEquals(listOf(SelfTestCheck.CLOCK), lamps.filter { it.light != LampLight.DARK }.map { it.check })
    }

    @Test
    fun testsTheConnection() = keeperTest { room ->
        val model = room.box()
        assertEquals(setOf(LampLight.DARK), model.lights())
        val gate = room.api.stop("runSelfTest")
        model.runTest()
        model.runTest()
        assertTrue(model.state.value.test.isRunning)
        gate.complete(Unit)
        assertEquals(1, room.api.count("runSelfTest"))
        val test = model.state.value.test
        assertEquals(setOf(LampLight.GREEN, LampLight.YELLOW, LampLight.DARK), model.lights())
        assertEquals(SelfTestReason.NO_CAA_RECORD, test.lamps.single { it.light == LampLight.YELLOW }.reason)
        assertTrue("a.example" in assertNotNull(test.report).outsideCommand)
    }

    @Test
    fun aChangeOfTheModeTurnsTheLampsOff() = keeperTest { room ->
        val model = room.box()
        model.runTest()
        model.addRule(RuleList.BLOCK, "b.example")
        assertTrue(LampLight.GREEN in model.lights())
        model.move(FederationMode.OFF)
        assertEquals(SelfTestState(), model.state.value.test)
        // The old results don't come back with the old mode.
        model.move(FederationMode.OPEN)
        assertEquals(SelfTestState(), model.state.value.test)
    }

    @Test
    fun aTestForTheOldModeHasNoResults() = keeperTest { room ->
        val model = room.box()
        val gate = room.api.stop("runSelfTest")
        model.runTest()
        model.move(FederationMode.OFF)
        model.move(FederationMode.OPEN)
        gate.complete(Unit)
        assertEquals(SelfTestState(), model.state.value.test)
    }

    @Test
    fun theLimitKeepsTheLastResults() = keeperTest { room ->
        val model = room.box()
        repeat(5) { model.runTest() }
        val last = model.state.value.test
        assertNotNull(last.report)
        model.runTest()
        val limit = AdministrationProblem(ProblemKind.TOO_MANY_REQUESTS, ApiErrorCode.TOO_MANY_REQUESTS)
        assertEquals(last.copy(problem = limit), model.state.value.test)
    }

    @Test
    fun aTestWithoutAnAnswerHasNoResults() = keeperTest { room ->
        val model = room.box()
        model.runTest()
        room.api.reject("runSelfTest", noConnection)
        model.runTest()
        assertEquals(SelfTestState(problem = AdministrationProblem(ProblemKind.NO_CONNECTION)), model.state.value.test)
    }

    @Test
    fun showsTheOrderForANewDomain() = keeperTest { room ->
        room.server.federation.setMode(FederationMode.OFF)
        val model = room.box()
        assertEquals(DomainSteps(false, false, false, false), model.state.value.domainSteps)
        room.server.federation.confirmKeyBackup(assertNotNull(model.state.value.settings?.key).id)
        model.refresh()
        model.runTest()
        assertEquals(DomainSteps(hasKeyCopy = true, isTested = true, isOpen = false, isTestedAgain = false), model.state.value.domainSteps)
        model.move(FederationMode.OPEN)
        assertEquals(DomainSteps(hasKeyCopy = true, isTested = true, isOpen = true, isTestedAgain = false), model.state.value.domainSteps)
        model.runTest()
        assertEquals(DomainSteps(hasKeyCopy = true, isTested = true, isOpen = true, isTestedAgain = true), model.state.value.domainSteps)
    }

    @Test
    fun theDemoHasEachOutcome() = keeperTest { _ ->
        for (outcome in SelfTestOutcome.entries) {
            val demo = InMemoryGateway(MemorySeed.DEMO, domain = "a.example", selfTestOutcome = outcome)
            assertEquals(setOf(outcome), demo.federation.runSelfTest().results.map { it.outcome }.toSet())
        }
    }

    @Test
    fun theDemoHasManyReaders() = keeperTest { _ ->
        for (count in listOf(1, 12, 200)) {
            val demo = InMemoryGateway(MemorySeed.DEMO, readerCount = count)
            assertEquals(count, demo.accounts.getAccounts().accounts.size)
        }
    }
}
