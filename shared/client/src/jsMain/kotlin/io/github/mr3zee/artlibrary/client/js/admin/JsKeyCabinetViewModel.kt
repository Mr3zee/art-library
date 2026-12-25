@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.admin

import io.github.mr3zee.artlibrary.api.federation.InstanceKey
import io.github.mr3zee.artlibrary.client.admin.KeyAction
import io.github.mr3zee.artlibrary.client.admin.KeyCabinetState
import io.github.mr3zee.artlibrary.client.admin.KeyCabinetViewModel
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.toViewSource

@JsExport
@JsName("createKeyCabinetViewModel")
fun createJsKeyCabinetViewModel(gateway: JsGateway): JsKeyCabinetViewModel =
    JsKeyCabinetViewModel(KeyCabinetViewModel(gateway.session.administration))

/** The key cabinet. See `KeyCabinetViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("KeyCabinetViewModel")
class JsKeyCabinetViewModel internal constructor(private val model: KeyCabinetViewModel) :
    JsViewModel<KeyCabinetView>(model.toViewSource(::KeyCabinetView)) {
    fun refresh() = model.refresh()

    /** @param action `CONFIRM_COPY`, `REPLACE`, or `FINISH_REPLACEMENT` */
    fun offer(action: String) = model.offer(KeyAction.valueOf(action))

    fun confirm() = model.confirm()

    fun goBack() = model.goBack()
}

/**
 * See `KeyCabinetState` in `shared/client`.
 *
 * @property tag `KEY_REFUSED`, `NO_KEY_COPY`, `PROXY_PROBLEM`, or `NOTHING`
 * @property step its steps are values of `KeyAction`
 */
@JsExport
class KeyCabinetView internal constructor(state: KeyCabinetState) {
    val key: InstanceKeyView? = state.key?.let(::InstanceKeyView)
    val isRefused: Boolean = state.isRefused
    val tag: String = state.tag.name
    val isLoading: Boolean = state.isLoading
    val problem: AdministrationProblemView? = state.problem?.let(::AdministrationProblemView)
    val step: StepView<String> = state.step.toView { it.action.name }
}

/** See `InstanceKey` in `shared/api`. @property nextId the new key while a rotation waits, or `null` */
@JsExport
class InstanceKeyView internal constructor(key: InstanceKey) {
    val id: String = key.id
    val hasCopy: Boolean = key.backupConfirmed
    val nextId: String? = key.nextKeyId
    val document: String = key.document
}
