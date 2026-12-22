package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.client.GatewayException
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Instant

internal suspend fun assertError(status: Int, code: ApiErrorCode, call: suspend () -> Unit) {
    val exception = assertFailsWith<GatewayException> { call() }
    assertEquals(status to code, exception.status to exception.error?.code, exception.message)
}

internal class TestClock(private var now: Instant = Instant.parse("2026-12-22T10:00:00Z")) : Clock {
    override fun now(): Instant = now

    fun advance(duration: Duration) {
        now += duration
    }
}
