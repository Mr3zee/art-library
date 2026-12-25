package io.github.mr3zee.artlibrary.client.settings

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The settings of this device. The server doesn't know them.
 *
 * @property isLampOn false gives the room its night look
 * @property room the ID of the room that was open last, or `null` (P-164). `web/firstPicture.ts` reads it before the app is there.
 * @property region the region for the dates and the numbers, for example `DE`, or `null` for the region of the browser
 */
data class Settings(
    val isSoundOn: Boolean = true,
    val isLampOn: Boolean = true,
    val motion: MotionSetting = MotionSetting.SYSTEM,
    val region: String? = null,
    val room: String? = null,
)

enum class MotionSetting {
    /** The app follows the setting of the operating system. */
    SYSTEM,
    REDUCED,
    FULL;

    /** @param isReducedBySystem the setting of the operating system */
    fun isReduced(isReducedBySystem: Boolean): Boolean = when (this) {
        SYSTEM -> isReducedBySystem
        REDUCED -> true
        FULL -> false
    }
}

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

    fun setMotion(motion: MotionSetting) {
        storage.write(MOTION_KEY, motion.name)
        mutableState.value = mutableState.value.copy(motion = motion)
    }

    fun setRegion(region: String?) {
        storage.write(REGION_KEY, region.orEmpty())
        mutableState.value = mutableState.value.copy(region = region)
    }

    fun setRoom(room: String) {
        if (room == state.value.room) return
        storage.write(ROOM_KEY, room)
        mutableState.value = mutableState.value.copy(room = room)
    }

    // An unknown text is a value of a newer version, so it means the default.
    private fun load(): Settings {
        val default = Settings()
        return Settings(
            isSoundOn = storage.read(SOUND_KEY)?.toBooleanStrictOrNull() ?: default.isSoundOn,
            isLampOn = storage.read(LAMP_KEY)?.toBooleanStrictOrNull() ?: default.isLampOn,
            motion = storage.read(MOTION_KEY).let { text -> MotionSetting.entries.find { it.name == text } } ?: default.motion,
            region = storage.read(REGION_KEY)?.ifEmpty { null },
            room = storage.read(ROOM_KEY)?.ifEmpty { null },
        )
    }

    private companion object {
        const val SOUND_KEY = "sound"
        const val LAMP_KEY = "lamp"
        const val MOTION_KEY = "motion"
        const val REGION_KEY = "region"
        const val ROOM_KEY = "room"
    }
}
