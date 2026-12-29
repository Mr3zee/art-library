package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.api.federation.ProxyState
import kotlin.test.Test
import kotlin.test.assertEquals

class BrassKeyViewModelTest {
    @Test
    fun theFirstCauseIsOnTheTag() = keeperTest { room ->
        val model = room.key()
        suspend fun assertState(expected: BrassKeyState, change: (FederationSettings) -> FederationSettings) {
            room.changeSettings = change
            room.store.settings.refresh()
            assertEquals(expected, model.state.value)
        }

        fun FederationSettings.withCopy() = copy(key = key?.copy(backupConfirmed = true))
        assertState(BrassKeyState(isKeyRefused = true, isCopyMissing = true, ProxyState.NOT_TRUSTED, KeeperTag.KEY_REFUSED)) {
            it.copy(ownKeyRejectedSince = "2026-12-23", proxy = ProxyState.NOT_TRUSTED)
        }
        assertState(BrassKeyState(isCopyMissing = true, proxy = ProxyState.CLIENT_NOT_NAMED, tag = KeeperTag.NO_KEY_COPY)) {
            it.copy(proxy = ProxyState.CLIENT_NOT_NAMED)
        }
        for (proxy in listOf(ProxyState.CLIENT_NOT_NAMED, ProxyState.NOT_TRUSTED)) {
            assertState(BrassKeyState(proxy = proxy, tag = KeeperTag.PROXY_PROBLEM)) { it.withCopy().copy(proxy = proxy) }
        }
        for (proxy in listOf(ProxyState.NO_PROBLEM, ProxyState.UNKNOWN)) {
            assertState(BrassKeyState(proxy = proxy)) { it.withCopy().copy(proxy = proxy) }
        }
    }

    /** Without a domain there is no key, so nothing is missing. */
    @Test
    fun aLibraryAtHomeNeedsNothing() = keeperTest(domain = null) { room ->
        assertEquals(BrassKeyState(proxy = ProxyState.NO_PROBLEM), room.key().state.value)
    }
}
