package io.github.mr3zee.artlibrary.client.admin

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * @property offered the first motion showed what will happen, and the second motion does it
 * @property running the call for this action has no answer yet
 * @property failed the action that [problem] is about. It needs its first motion again.
 */
data class StepState<out Action : Any>(
    val offered: Action? = null,
    val running: Action? = null,
    val failed: Action? = null,
    val problem: AdministrationProblem? = null,
)

/**
 * The two motions of a dangerous action, in one place for all objects of the administration.
 *
 * At most one action runs. While it runs, each call here does nothing, so a double click sends one request. Nothing sends an action a
 * second time by itself.
 *
 * @param onChange runs after each change of [state]
 * @param run sends the action, and returns its problem or `null`
 */
internal class TwoSteps<Action : Any>(
    private val scope: CoroutineScope,
    private val onChange: () -> Unit,
    private val run: suspend (Action) -> AdministrationProblem?,
) {
    var state = StepState<Action>()
        private set

    /** The first motion. It sends nothing. */
    fun offer(action: Action) {
        if (state.running == null) set(StepState(offered = action))
    }

    /** The second motion. Without a first one, it does nothing. */
    fun confirm() {
        state.offered?.let(::doAtOnce)
    }

    /** For an action that the user can take back. It needs one motion. */
    fun doAtOnce(action: Action) {
        if (state.running != null) return
        val started = StepState(running = action)
        set(started)
        scope.launch {
            val problem = run(action)
            // After a change of the reader, the answer belongs to nobody.
            if (state === started) set(if (problem == null) StepState() else StepState(failed = action, problem = problem))
        }
    }

    /** The way back from the first motion. It also puts the problem away. */
    fun goBack() {
        if (state.running == null) set(StepState())
    }

    /** Takes the offer back when a new answer of the server makes it impossible. For the calculation of a state, so it doesn't call [onChange]. */
    fun keepOfferIf(isPossible: (Action) -> Boolean) {
        val offered = state.offered ?: return
        if (!isPossible(offered)) state = StepState()
    }

    /** For a change of the reader. It doesn't call [onChange]. */
    fun forget() {
        state = StepState()
    }

    private fun set(next: StepState<Action>) {
        state = next
        onChange()
    }
}
