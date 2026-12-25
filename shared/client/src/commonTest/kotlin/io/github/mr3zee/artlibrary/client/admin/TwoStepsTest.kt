package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.client.ProblemKind
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals

@OptIn(ExperimentalCoroutinesApi::class)
class TwoStepsTest {
    private val sent = mutableListOf<String>()
    private val shown = mutableListOf<StepState<String>>()
    private var answer = CompletableDeferred<AdministrationProblem?>()
    private val problem = AdministrationProblem(ProblemKind.UNCONFIRMED)

    private fun TestScope.steps(): TwoSteps<String> {
        lateinit var steps: TwoSteps<String>
        steps = TwoSteps(this, onChange = { shown += steps.state }) {
            sent += it
            answer.await()
        }
        return steps
    }

    @Test
    fun onlyTheSecondMotionSends() = runTest {
        val steps = steps()
        steps.confirm()
        steps.offer("a")
        runCurrent()
        assertEquals(emptyList(), sent)
        steps.confirm()
        runCurrent()
        assertEquals(listOf("a"), sent)
        answer.complete(null)
        runCurrent()
        assertEquals(listOf(StepState(offered = "a"), StepState(running = "a"), StepState()), shown)
    }

    @Test
    fun theWayBackSendsNothing() = runTest {
        val steps = steps()
        steps.offer("a")
        steps.goBack()
        steps.confirm()
        runCurrent()
        assertEquals(emptyList(), sent)
        assertEquals(StepState(), steps.state)
    }

    @Test
    fun aDoubleCallSendsOneTime() = runTest {
        val steps = steps()
        steps.offer("a")
        steps.confirm()
        steps.confirm()
        steps.doAtOnce("a")
        steps.offer("b")
        steps.goBack()
        runCurrent()
        assertEquals(StepState(running = "a"), steps.state)
        assertEquals(listOf("a"), sent)
        answer.complete(null)
    }

    /** After a problem, the second motion alone sends nothing. */
    @Test
    fun aFailedActionNeedsItsFirstMotionAgain() = runTest {
        val steps = steps()
        steps.offer("a")
        steps.confirm()
        answer.complete(problem)
        runCurrent()
        assertEquals(StepState(failed = "a", problem = problem), steps.state)
        steps.confirm()
        runCurrent()
        assertEquals(listOf("a"), sent)
        steps.goBack()
        assertEquals(StepState(), steps.state)
    }

    @Test
    fun aLateAnswerChangesNothing() = runTest {
        val steps = steps()
        steps.doAtOnce("a")
        runCurrent()
        steps.forget()
        steps.offer("b")
        answer.complete(problem)
        runCurrent()
        assertEquals(StepState(offered = "b"), steps.state)
    }

    @Test
    fun takesAnImpossibleOfferBack() = runTest {
        val steps = steps()
        steps.offer("a")
        steps.keepOfferIf { it == "a" }
        assertEquals(StepState(offered = "a"), steps.state)
        steps.keepOfferIf { it == "b" }
        assertEquals(StepState(), steps.state)
    }
}
