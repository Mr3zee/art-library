package io.github.mr3zee.artlibrary.client.settings

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class SettingsViewModelTest {
    private class MapStorage(val values: MutableMap<String, String> = mutableMapOf()) : SettingsStorage {
        override fun read(key: String): String? = values[key]

        override fun write(key: String, value: String) {
            values[key] = value
        }
    }

    private fun TestScope.model(store: SettingsStore) =
        SettingsViewModel(store, UnconfinedTestDispatcher(testScheduler)).apply { subscribe {} }

    @Test
    fun soundIsOnByDefault() = runTest {
        val storage = MapStorage()
        model(SettingsStore(storage)).use { assertTrue(it.state.value.isSoundOn) }
        assertEquals(emptyMap(), storage.values)
    }

    @Test
    fun keepsTheSwitchForTheNextStart() = runTest {
        val storage = MapStorage()
        model(SettingsStore(storage)).use {
            it.toggleSound()
            assertFalse(it.state.value.isSoundOn)
        }
        model(SettingsStore(storage)).use {
            assertFalse(it.state.value.isSoundOn)
            it.toggleSound()
        }
        assertTrue(SettingsStore(storage).state.value.isSoundOn)
    }

    @Test
    fun startsWithTheStoredValueBeforeTheFirstSubscription() {
        val store = SettingsStore(MapStorage(mutableMapOf("sound" to "false")))
        SettingsViewModel(store, UnconfinedTestDispatcher()).use { assertFalse(it.state.value.isSoundOn) }
    }

    /** `web/firstPicture.ts` reads the same key before the app is there. */
    @Test
    fun keepsTheRoomForTheNextStart() = runTest {
        val storage = MapStorage()
        model(SettingsStore(storage)).use {
            assertNull(it.state.value.room)
            it.setRoom("films")
        }
        assertEquals("films", storage.values["room"])
        assertEquals("films", SettingsStore(storage).state.value.room)
    }

    @Test
    fun keepsTheLampForTheNextStart() = runTest {
        val storage = MapStorage()
        model(SettingsStore(storage)).use {
            assertTrue(it.state.value.isLampOn)
            it.setLampOn(false)
        }
        model(SettingsStore(storage)).use {
            assertFalse(it.state.value.isLampOn)
            assertTrue(it.state.value.isSoundOn)
        }
    }

    @Test
    fun allViewModelsOfAStoreShowTheSameSettings() = runTest {
        val store = SettingsStore(MapStorage())
        model(store).use { first ->
            model(store).use { second ->
                first.toggleSound()
                assertFalse(second.state.value.isSoundOn)
            }
        }
    }

    @Test
    fun anUnknownValueMeansTheDefault() {
        assertTrue(SettingsStore(MapStorage(mutableMapOf("sound" to "loud"))).state.value.isSoundOn)
    }

    @Test
    fun theLampStaysOffForTheNextStart() = runTest {
        val storage = MapStorage()
        model(SettingsStore(storage)).use {
            assertTrue(it.state.value.isLampOn)
            it.setLampOn(false)
            assertFalse(it.state.value.isLampOn)
        }
        model(SettingsStore(storage)).use {
            assertFalse(it.state.value.isLampOn)
            it.setLampOn(true)
        }
        assertEquals(Settings(), SettingsStore(storage).state.value)
    }

    @Test
    fun overridesTheMotionOfTheSystem() = runTest {
        val storage = MapStorage()
        model(SettingsStore(storage)).use {
            assertEquals(MotionSetting.SYSTEM, it.state.value.motion)
            it.setMotion(MotionSetting.REDUCED)
            assertEquals(MotionSetting.REDUCED, it.state.value.motion)
        }
        assertEquals(MotionSetting.REDUCED, SettingsStore(storage).state.value.motion)
        for (system in listOf(true, false)) {
            assertEquals(system, MotionSetting.SYSTEM.isReduced(system))
            assertTrue(MotionSetting.REDUCED.isReduced(system))
            assertFalse(MotionSetting.FULL.isReduced(system))
        }
        assertEquals(MotionSetting.SYSTEM, SettingsStore(MapStorage(mutableMapOf("motion" to "slow"))).state.value.motion)
    }
}
