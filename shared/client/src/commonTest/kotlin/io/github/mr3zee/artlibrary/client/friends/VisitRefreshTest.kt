package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.client.GatewayException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant

class VisitRefreshTest {
    private val start = Instant.parse("2026-12-23T10:00:00Z")
    private val refresh = VisitRefresh.confirmed(start)
    private val offline = error(503, ApiErrorCode.FRIEND_OFFLINE)
    private val noConnection = GatewayException("No connection.")

    private fun error(status: Int, code: ApiErrorCode) = GatewayException(code.name, status, ApiError(code, code.name))

    @Test
    fun asksAgainAndCloses() {
        assertEquals(start + 5.minutes, refresh.nextRequestAt)
        assertEquals(start + 6.minutes, refresh.closesAt)
        val changed = error(409, ApiErrorCode.FRIEND_LIBRARY_CHANGED)
        for (error in listOf(offline, noConnection, changed, error(409, ApiErrorCode.FRIEND_LOCK_CHECK))) {
            val failedAt = start + 5.minutes + 10.seconds
            val second = assertNotNull(refresh.afterFailure(error, failedAt))
            assertEquals(failedAt + 30.seconds, second.nextRequestAt)
            assertEquals(refresh.closesAt, second.closesAt)
            assertNull(second.afterFailure(error, failedAt + 31.seconds))
        }
    }

    @Test
    fun closesAtOnceAfterFinalAnswer() {
        val codes = listOf(
            404 to ApiErrorCode.NOT_FRIENDS, 409 to ApiErrorCode.FRIEND_PAUSED, 401 to ApiErrorCode.UNAUTHENTICATED,
        )
        for ((status, code) in codes) assertNull(refresh.afterFailure(error(status, code), start + 1.minutes), code.name)
    }

    @Test
    fun closesAfterSixMinutesAlsoForTheFirstFailure() {
        assertNull(refresh.afterFailure(offline, start + 6.minutes))
    }
}
