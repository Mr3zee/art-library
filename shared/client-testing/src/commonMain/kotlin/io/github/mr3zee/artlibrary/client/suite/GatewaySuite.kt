package io.github.mr3zee.artlibrary.client.suite

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.test.TestResult
import kotlin.concurrent.Volatile
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Instant

/**
 * Tests of the HTTP API that every [GatewayApi] must pass. The in-memory gateway runs them in `shared/client`, and the
 * real services run them in `services/all-in-one`.
 */
abstract class GatewaySuite {
    protected val clock = TestClock()

    /** Creates a gateway without accounts, which uses [clock]. It has no session. */
    protected abstract fun newGateway(mode: RegistrationMode = RegistrationMode.OPEN): GatewayApi

    protected abstract fun run(test: suspend () -> Unit): TestResult
}

/** Registers a reader and opens the first room, as the app does. A new account has no room. */
suspend fun GatewayApi.registerReader(userName: String, wing: Wing = Wing.BOOKS, password: String = "correct horse"): Account =
    auth.register(RegisterRequest(userName, password, userName.replaceFirstChar { it.uppercase() })).also { wings.openWing(wing) }

suspend fun assertError(status: Int, code: ApiErrorCode, call: suspend () -> Unit) {
    val exception = assertFailsWith<GatewayException> { call() }
    assertEquals(status to code, exception.status to exception.error?.code, exception.message)
}

/** The change of the instance key fails with [reason], which the app shows. */
suspend fun assertRefused(reason: ApiErrorReason, call: suspend () -> Unit) {
    val exception = assertFailsWith<GatewayException> { call() }
    val expected = Triple(409, ApiErrorCode.CONFLICT, reason)
    assertEquals(expected, Triple(exception.status, exception.error?.code, exception.error?.reason), exception.message)
}

class TestClock(@Volatile private var now: Instant = Instant.parse("2026-12-22T10:00:00Z")) : Clock {
    override fun now(): Instant = now

    fun advance(duration: Duration) {
        now += duration
    }
}
