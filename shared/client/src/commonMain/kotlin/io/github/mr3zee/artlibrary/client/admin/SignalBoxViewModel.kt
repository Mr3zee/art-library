package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.api.federation.InstanceRule
import io.github.mr3zee.artlibrary.api.federation.KnownInstance
import io.github.mr3zee.artlibrary.api.federation.ProxyState
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.federation.SelfTestReport
import io.github.mr3zee.artlibrary.client.ProblemKind
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** A change of the block list or the allowlist. Each one is easy to take back, so it needs one motion. */
sealed interface ListChange {
    /** @property pattern `b.example`, or `*.b.example` for this domain and all names under it */
    data class Add(val list: RuleList, val pattern: String) : ListChange
    data class Remove(val ruleId: String) : ListChange
}

/**
 * @property report the results for the current mode, or `null`. The server doesn't keep them.
 * @property lamps dark while a test runs, and without a [report]
 * @property problem why the last test gave no results. After [ProblemKind.TOO_MANY_REQUESTS], the results from before are still there.
 */
data class SelfTestState(
    val isRunning: Boolean = false,
    val report: SelfTestReport? = null,
    val lamps: List<Lamp> = lampsOf(null),
    val problem: AdministrationProblem? = null,
)

/**
 * The four steps for a new domain. The server doesn't ask for this order.
 *
 * @property isTested a test had no failure since the page opened
 * @property isTestedAgain the same for the current mode, which isn't "off"
 */
data class DomainSteps(val hasKeyCopy: Boolean, val isTested: Boolean, val isOpen: Boolean, val isTestedAgain: Boolean)

/**
 * @property settings the last answer, or `null` before the first one. Without a domain, the lever and the test don't work.
 * @property problem the last load failed. With [settings], they can be out of date.
 * @property lever the change of the mode
 * @property lists the change of a list
 * @property domainSteps `null` without a domain
 */
data class SignalBoxState(
    val settings: FederationSettings? = null,
    val isLoading: Boolean = false,
    val problem: AdministrationProblem? = null,
    val lever: StepState<FederationMode> = StepState(),
    val lists: StepState<ListChange> = StepState(),
    val test: SelfTestState = SelfTestState(),
    val domainSteps: DomainSteps? = null,
) {
    val hasDomain: Boolean get() = settings?.domain != null
    val blocked: List<InstanceRule> get() = rules(RuleList.BLOCK)
    val allowed: List<InstanceRule> get() = rules(RuleList.ALLOW)
    val knownInstances: List<KnownInstance> get() = settings?.knownInstances.orEmpty()
    val proxy: ProxyState get() = settings?.proxy ?: ProxyState.UNKNOWN

    private fun rules(list: RuleList) = settings?.rules.orEmpty().filter { it.list == list }
}

/** The signal box: the contact with other instances, its lists, and the self-test. */
class SignalBoxViewModel(
    store: AdministrationStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : AdministrationViewModel<SignalBoxState>(SignalBoxState(), store, dispatcher) {
    override val parts = listOf(store.settings)
    private val lever = TwoSteps<FederationMode>(scope, onChange = ::show) { mode -> store.settings.change { federation.setMode(mode) } }
    private val lists = TwoSteps<ListChange>(scope, onChange = ::show, run = ::send)

    private var test = SelfTestState()
    private var isTested = false

    /** The mode that [test] belongs to. */
    private var testedMode: FederationMode? = null

    /** The first motion of the lever. */
    fun offerMode(mode: FederationMode) {
        if (canMoveTo(mode)) lever.offer(mode)
    }

    /** The second motion of the lever. */
    fun confirmMode() = lever.confirm()

    /** The way back of the lever. It also puts the problem away. */
    fun leaveMode() = lever.goBack()

    private fun canMoveTo(mode: FederationMode): Boolean {
        val settings = store.settings.value ?: return false
        return settings.domain != null && mode != settings.mode && mode != FederationMode.UNKNOWN
    }

    /** Friendships with a blocked instance pause, and none ends. The server checks the pattern. */
    fun addRule(list: RuleList, pattern: String) = change(ListChange.Add(list, pattern))

    fun removeRule(ruleId: String) = change(ListChange.Remove(ruleId))

    fun putListProblemAway() = lists.goBack()

    private fun change(change: ListChange) {
        if (store.settings.value != null) lists.doAtOnce(change)
    }

    private suspend fun send(change: ListChange): AdministrationProblem? = when (change) {
        is ListChange.Add -> store.settings.change { federation.addRule(change.list, change.pattern) }
        is ListChange.Remove -> store.settings.change { federation.removeRule(change.ruleId) }
    }

    /** Takes up to 30 seconds. The server allows 5 tests in 10 minutes. */
    fun runTest() {
        if (test.isRunning || !state.value.hasDomain) return
        val before = test
        val started = SelfTestState(isRunning = true)
        setTest(started)
        scope.launch {
            val reply = store.ask { federation.runSelfTest() }
            // After a change of the mode or the reader, the results aren't true any more.
            if (test !== started) return@launch
            when (reply) {
                is Reply.Done -> {
                    if (reply.value.hasNoFailure) isTested = true
                    setTest(SelfTestState(report = reply.value, lamps = lampsOf(reply.value)))
                }

                is Reply.Failed -> {
                    val problem = reply.error.toLoadProblem()
                    val isRefused = problem.kind == ProblemKind.TOO_MANY_REQUESTS
                    setTest(if (isRefused) before.copy(problem = problem) else SelfTestState(problem = problem))
                }

                Reply.Late -> setTest(SelfTestState())
            }
        }
    }

    private fun setTest(next: SelfTestState) {
        test = next
        show()
    }

    override fun show() {
        val answer = store.settings.state.value
        val settings = answer.value
        if (settings?.mode != testedMode) {
            testedMode = settings?.mode
            test = SelfTestState()
        }
        lever.keepOfferIf(::canMoveTo)
        mutableState.value = SignalBoxState(
            settings, answer.isLoading, answer.problem, lever.state, lists.state, test, settings?.let(::domainSteps),
        )
    }

    private fun domainSteps(settings: FederationSettings): DomainSteps? {
        if (settings.domain == null) return null
        val isOpen = settings.mode != FederationMode.OFF
        return DomainSteps(
            hasKeyCopy = settings.key?.backupConfirmed == true,
            isTested = isTested,
            isOpen = isOpen,
            isTestedAgain = isOpen && test.report?.hasNoFailure == true,
        )
    }

    private val SelfTestReport.hasNoFailure: Boolean get() = lampsOf(this).none { it.light == LampLight.RED }

    override fun forgetOwnState() {
        lever.forget()
        lists.forget()
        test = SelfTestState()
        testedMode = null
        isTested = false
    }
}
