package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.library.ApplyResult
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.with
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.suite.TestClock
import io.github.mr3zee.artlibrary.client.suite.assertError
import io.github.mr3zee.artlibrary.common.PostgresServer
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.assertIs
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

const val PASSWORD = "correct horse"

/** Registers a reader and opens the room of the books, as the app does. */
suspend fun GatewayApi.register(userName: String, inviteCode: String? = null) =
    auth.register(RegisterRequest(userName, PASSWORD, userName, inviteCode)).also { wings.openWing(Wing.BOOKS) }

/** The reader confirms the card "What friends see" with all switches on. Before it, friends see no room, so a test about a visit needs it. */
suspend fun GatewayApi.confirmWhatFriendsSee() = sharing.setSwitches(SharingSwitches.DEFAULT)

fun Library.after(change: LibraryChange): Library = assertIs<ApplyResult.Applied>(with(change)).library

suspend fun assertUnavailable(call: suspend () -> Unit) = assertError(503, ApiErrorCode.SERVICE_UNAVAILABLE, call = call)

/** Tries again until [isDone]. The limit is only for a broken build: it is much longer than each wait needs. */
suspend fun waitUntil(isDone: suspend () -> Boolean) = withTimeout(60.seconds) {
    while (!isDone()) delay(20.milliseconds)
}

/** Runs [test] with a new stack and the first account `ann`, whose browser is the parameter. */
fun stackTest(
    mode: RegistrationMode = RegistrationMode.OPEN,
    clock: TestClock = TestClock(),
    postgres: PostgresServer = TestPostgres,
    test: suspend RealStack.(ann: GatewayClient) -> Unit,
) = RealStack(mode, clock, postgres).use { stack ->
    runBlocking {
        val ann = stack.client()
        ann.register("ann")
        stack.test(ann)
    }
}
