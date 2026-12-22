package io.github.mr3zee.artlibrary.client.settings

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** The settings of this device. The server doesn't know them. */
data class Settings(val isSoundOn: Boolean = true, val isLampOn: Boolean = true)

/**
 * The place where a platform keeps small values between two starts of the app. A failure isn't an error: the
 * storage then returns `null` and forgets the value.
 */
interface SettingsStorage {
    fun read(key: String): String?

    fun write(key: String, value: String)
}

/** The settings that all view models of one device share. */
class SettingsStore(private val storage: SettingsStorage) {
    private val mutableState by lazy { MutableStateFlow(load()) }
    val state: StateFlow<Settings> get() = mutableState.asStateFlow()

    fun setSoundOn(isOn: Boolean) {
        storage.write(SOUND_KEY, isOn.toString())
        mutableState.value = mutableState.value.copy(isSoundOn = isOn)
    }

    fun setLampOn(isOn: Boolean) {
        storage.write(LAMP_KEY, isOn.toString())
        mutableState.value = mutableState.value.copy(isLampOn = isOn)
    }

    // An unknown text is a value of a newer version, so it means the default.
    private fun load() = Settings(
        isSoundOn = storage.read(SOUND_KEY)?.toBooleanStrictOrNull() ?: Settings().isSoundOn,
        isLampOn = storage.read(LAMP_KEY)?.toBooleanStrictOrNull() ?: Settings().isLampOn,
    )

    private companion object {
        const val SOUND_KEY = "sound"
        const val LAMP_KEY = "lamp"
    }
}
