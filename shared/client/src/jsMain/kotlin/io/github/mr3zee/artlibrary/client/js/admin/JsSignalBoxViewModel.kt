@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.admin

import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.InstanceRule
import io.github.mr3zee.artlibrary.api.federation.KnownInstance
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.federation.SelfTestCheck
import io.github.mr3zee.artlibrary.api.federation.SelfTestResult
import io.github.mr3zee.artlibrary.client.admin.DomainSteps
import io.github.mr3zee.artlibrary.client.admin.Lamp
import io.github.mr3zee.artlibrary.client.admin.ListChange
import io.github.mr3zee.artlibrary.client.admin.SelfTestState
import io.github.mr3zee.artlibrary.client.admin.SignalBoxState
import io.github.mr3zee.artlibrary.client.admin.SignalBoxViewModel
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.toViewSource

@JsExport
@JsName("createSignalBoxViewModel")
fun createJsSignalBoxViewModel(gateway: JsGateway): JsSignalBoxViewModel =
    JsSignalBoxViewModel(SignalBoxViewModel(gateway.session.administration))

/** The signal box. See `SignalBoxViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("SignalBoxViewModel")
class JsSignalBoxViewModel internal constructor(private val model: SignalBoxViewModel) :
    JsViewModel<SignalBoxView>(model.toViewSource(::SignalBoxView)) {
    fun refresh() = model.refresh()

    /** @param mode `OFF`, `OPEN`, or `ALLOWLIST` */
    fun offerMode(mode: String) = model.offerMode(FederationMode.valueOf(mode))

    fun confirmMode() = model.confirmMode()

    fun leaveMode() = model.leaveMode()

    /** @param list `BLOCK` or `ALLOW` */
    fun addRule(list: String, pattern: String) = model.addRule(RuleList.valueOf(list), pattern)

    fun removeRule(ruleId: String) = model.removeRule(ruleId)

    fun putListProblemAway() = model.putListProblemAway()

    fun runTest() = model.runTest()
}

/**
 * See `SignalBoxState` in `shared/client`.
 *
 * @property isLoaded false: the other values have no meaning yet
 * @property mode `OFF`, `OPEN`, `ALLOWLIST`, or `UNKNOWN`
 * @property proxy `NO_PROBLEM`, `NOT_TRUSTED`, `CLIENT_NOT_NAMED`, or `UNKNOWN`
 * @property lever its steps are modes
 */
@JsExport
class SignalBoxView internal constructor(state: SignalBoxState) {
    val isLoaded: Boolean = state.settings != null
    val isLoading: Boolean = state.isLoading
    val problem: AdministrationProblemView? = state.problem?.let(::AdministrationProblemView)
    val domain: String? = state.settings?.domain
    val endpoint: String? = state.settings?.endpoint
    val endpointsVersion: Double? = state.settings?.endpointsVersion?.toDouble()
    val proxy: String = state.proxy.name
    val mode: String = (state.settings?.mode ?: FederationMode.UNKNOWN).name
    val lever: StepView<String> = state.lever.toView { it.name }
    val blocked: Array<RuleView> = state.blocked.map(::RuleView).toTypedArray()
    val allowed: Array<RuleView> = state.allowed.map(::RuleView).toTypedArray()
    val knownInstances: Array<KnownInstanceView> = state.knownInstances.map(::KnownInstanceView).toTypedArray()
    val lists: StepView<ListChangeView> = state.lists.toView(::ListChangeView)
    val test: SelfTestView = SelfTestView(state.test)
    val domainSteps: DomainStepsView? = state.domainSteps?.let(::DomainStepsView)
}

@JsExport
class RuleView internal constructor(rule: InstanceRule) {
    val id: String = rule.id
    val pattern: String = rule.pattern
}

/** The change of a list. [list] and [pattern] are for a new entry, and [ruleId] is for a removed one. */
@JsExport
class ListChangeView internal constructor(change: ListChange) {
    val list: String? = (change as? ListChange.Add)?.list?.name
    val pattern: String? = (change as? ListChange.Add)?.pattern
    val ruleId: String? = (change as? ListChange.Remove)?.ruleId
}

/**
 * See `KnownInstance` in `shared/api`.
 *
 * @property reachability `REACHABLE`, `NOT_REACHABLE`, or `UNKNOWN`
 * @property error a value of `InstanceErrorKind`, or `null`
 * @property errorDay `2026-12-23` in UTC, or `null`
 */
@JsExport
class KnownInstanceView internal constructor(instance: KnownInstance) {
    val domain: String = instance.domain
    val reachability: String = instance.reachability.name
    val error: String? = instance.lastError?.kind?.name
    val errorDay: String? = instance.lastError?.day
    val hasNewLock: Boolean = instance.newLock
}

/**
 * See `SelfTestState` in `shared/client`.
 *
 * @property hasReport the lamps have results for the current mode
 * @property lamps one for each check, always in the same order
 * @property unknownResults the results of checks that this app doesn't know
 * @property outsideCommand a command for a computer in another network, or `null` without a report
 */
@JsExport
class SelfTestView internal constructor(state: SelfTestState) {
    val isRunning: Boolean = state.isRunning
    val hasReport: Boolean = state.report != null
    val lamps: Array<LampView> = state.lamps.map(::LampView).toTypedArray()
    val unknownResults: Array<UnknownResultView> =
        state.report?.results.orEmpty().filter { it.check == SelfTestCheck.UNKNOWN }.map(::UnknownResultView).toTypedArray()
    val outsideCommand: String? = state.report?.outsideCommand
    val problem: AdministrationProblemView? = state.problem?.let(::AdministrationProblemView)
}

/**
 * @property check a value of `SelfTestCheck`
 * @property light `DARK`, `GREEN`, `YELLOW`, or `RED`. Only `GREEN` is a success.
 * @property outcome a value of `SelfTestOutcome`, or `null` without a result
 * @property reason a value of `SelfTestReason`, or `null`
 */
@JsExport
class LampView internal constructor(lamp: Lamp) {
    val check: String = lamp.check.name
    val light: String = lamp.light.name
    val outcome: String? = lamp.outcome?.name
    val reason: String? = lamp.reason?.name
}

@JsExport
class UnknownResultView internal constructor(result: SelfTestResult) {
    val outcome: String = result.outcome.name
    val reason: String? = result.reason?.name
}

/** See `DomainSteps` in `shared/client`. */
@JsExport
class DomainStepsView internal constructor(steps: DomainSteps) {
    val hasKeyCopy: Boolean = steps.hasKeyCopy
    val isTested: Boolean = steps.isTested
    val isOpen: Boolean = steps.isOpen
    val isTestedAgain: Boolean = steps.isTestedAgain
}
