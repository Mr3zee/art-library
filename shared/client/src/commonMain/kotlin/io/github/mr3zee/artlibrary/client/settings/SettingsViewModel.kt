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

    /**
     * Sets the lamp of the room. The room is dark without it, but all books stay readable. When the user turns the lamp on,
     * the caller loads the library again (P-035), because the settings don't know the library.
     */
    fun setLampOn(isOn: Boolean) {
        store.setLampOn(isOn)
    }

    fun setMotion(motion: MotionSetting) {
        store.setMotion(motion)
    }

    /** @param region two letters, or `null` for the region of the browser */
    fun setRegion(region: String?) {
        store.setRegion(region)
    }

    /** The next start of the app on this device shows this room. */
    fun setRoom(room: String) {
        store.setRoom(room)
    }
}
