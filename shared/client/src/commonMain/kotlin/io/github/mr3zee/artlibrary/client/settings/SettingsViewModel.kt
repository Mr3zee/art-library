package io.github.mr3zee.artlibrary.client.settings

import io.github.mr3zee.artlibrary.client.ViewModel
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** The switches for the settings of this device. */
class SettingsViewModel(
    private val store: SettingsStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<Settings>(store.state.value, dispatcher) {
    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { mutableState.value = it } }
    }

    fun toggleSound() {
        store.setSoundOn(!store.state.value.isSoundOn)
    }

    /** Sets the lamp of the room. The room is dark without it, but all books stay readable. */
    fun setLampOn(isOn: Boolean) {
        store.setLampOn(isOn)
    }
}
