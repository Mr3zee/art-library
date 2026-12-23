@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.settings

import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.settings.MotionSetting
import io.github.mr3zee.artlibrary.client.settings.Settings
import io.github.mr3zee.artlibrary.client.settings.SettingsStorage
import io.github.mr3zee.artlibrary.client.settings.SettingsStore
import io.github.mr3zee.artlibrary.client.settings.SettingsViewModel

/** All view models that this function creates share the settings of the browser. */
@JsExport
@JsName("createSettingsViewModel")
fun createJsSettingsViewModel(): JsSettingsViewModel = JsSettingsViewModel(SettingsViewModel(browserSettings))

@JsExport
@JsName("SettingsViewModel")
class JsSettingsViewModel internal constructor(private val model: SettingsViewModel) :
    JsViewModel<SettingsView>(model.toViewSource(::SettingsView)) {
    fun toggleSound() {
        model.toggleSound()
    }

    fun setLampOn(isOn: Boolean) {
        model.setLampOn(isOn)
    }

    /** Turns the lamp off or on. When the result is `true`, call `reload` of the bookcase. */
    fun pullLampCord(): Boolean = model.pullLampCord()

    /** @param motion `SYSTEM`, `REDUCED`, or `FULL` */
    fun setMotion(motion: String) {
        model.setMotion(MotionSetting.valueOf(motion))
    }
}

/** @property motion `SYSTEM`, `REDUCED`, or `FULL` */
@JsExport
class SettingsView internal constructor(private val settings: Settings) {
    val isSoundOn: Boolean = settings.isSoundOn
    val isLampOn: Boolean = settings.isLampOn
    val motion: String = settings.motion.name

    /** @param isReducedBySystem the result of the media query `prefers-reduced-motion: reduce` */
    fun isMotionReduced(isReducedBySystem: Boolean): Boolean = settings.motion.isReduced(isReducedBySystem)
}

private val browserSettings by lazy { SettingsStore(LocalStorage) }

/** The access to `localStorage` throws when the user blocks the data of the site. */
private object LocalStorage : SettingsStorage {
    private const val PREFIX = "art-library."
    private val storage: dynamic get() = js("globalThis.localStorage")

    override fun read(key: String): String? =
        try {
            storage.getItem(PREFIX + key) as String?
        } catch (_: Throwable) {
            null
        }

    override fun write(key: String, value: String) {
        try {
            storage.setItem(PREFIX + key, value)
        } catch (_: Throwable) {
            // The setting is valid until the page closes.
        }
    }
}
