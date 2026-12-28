package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.asRefusal
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ValueName
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.testTimeSource
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.asException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

@OptIn(ExperimentalCoroutinesApi::class)
class GrpcCallsTest {
    private fun failure(
        code: GrpcStatusCode,
        description: String? = null,
        codes: Map<GrpcStatusCode, ApiErrorCode> = emptyMap(),
    ): ApiException = assertFailsWith<ApiException> {
        runBlocking { grpcCall<Unit>(codes) { throw code.asException(description) } }
    }

    @Test
    fun mapsStatusCodes() {
        val expected = mapOf(
            GrpcStatusCode.INVALID_ARGUMENT to (400 to ApiErrorCode.BAD_REQUEST),
            GrpcStatusCode.OUT_OF_RANGE to (400 to ApiErrorCode.BAD_REQUEST),
            GrpcStatusCode.UNAUTHENTICATED to (401 to ApiErrorCode.UNAUTHENTICATED),
            GrpcStatusCode.PERMISSION_DENIED to (403 to ApiErrorCode.FORBIDDEN),
            GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.NOT_FOUND),
            GrpcStatusCode.ALREADY_EXISTS to (409 to ApiErrorCode.CONFLICT),
            GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.CONFLICT),
            GrpcStatusCode.ABORTED to (409 to ApiErrorCode.CONFLICT),
            GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.TOO_MANY_REQUESTS),
            GrpcStatusCode.UNAVAILABLE to (503 to ApiErrorCode.SERVICE_UNAVAILABLE),
            GrpcStatusCode.CANCELLED to (503 to ApiErrorCode.SERVICE_UNAVAILABLE),
            GrpcStatusCode.DEADLINE_EXCEEDED to (504 to ApiErrorCode.SERVICE_UNAVAILABLE),
        )
        assertEquals(expected, expected.mapValues { (code, _) -> failure(code).let { it.status.value to it.code } })
    }

    @Test
    fun rethrowsStatusOfBugs() {
        for (code in listOf(GrpcStatusCode.INTERNAL, GrpcStatusCode.UNKNOWN, GrpcStatusCode.UNIMPLEMENTED)) {
            assertFailsWith<GrpcStatusException> { runBlocking { grpcCall<Unit> { throw code.asException() } } }
        }
    }

    @Test
    fun showsDescriptionOfClientErrorsOnly() {
        assertEquals("Taken.", failure(GrpcStatusCode.ALREADY_EXISTS, "Taken.").message)
        assertEquals(
            defaultMessage(ApiErrorCode.SERVICE_UNAVAILABLE),
            failure(GrpcStatusCode.UNAVAILABLE, "Connection refused: /10.0.0.1:8481").message,
        )
    }

    @Test
    fun sendsTheReasonAndTheValuesOn() {
        fun failure(refusal: Refusal) = assertFailsWith<ApiException> {
            runBlocking { grpcCall<Unit> { throw GrpcStatusCode.INVALID_ARGUMENT.asRefusal("text", refusal) } }
        }
        val exception = failure(Refusal(RefusalReason.OUT_OF_RANGE, ValueName.PAGE_COUNT, min = 1, max = 20_000, ItemKind.BOOK))
        assertEquals(ApiErrorReason.OUT_OF_RANGE to ApiErrorValues(ValueName.PAGE_COUNT, 1, 20_000, ItemKind.BOOK), exception.reason to exception.values)
        assertEquals(null to null, failure(Refusal()).let { it.reason to it.values })
    }

    /** The in-memory gateway and the tests go from one to the other by the name. */
    @Test
    fun eachReasonHasTheSameNameInTheHttpApi() {
        assertEquals(RefusalReason.entries.map { it.name }, ApiErrorReason.entries.map { it.name })
        for (reason in RefusalReason.entries) assertEquals(reason.name, reason.toApi().name)
    }

    @Test
    fun usesCodeOfTheCall() {
        val codes = mapOf(GrpcStatusCode.NOT_FOUND to ApiErrorCode.EDITION_NOT_FOUND)
        val exception = failure(GrpcStatusCode.NOT_FOUND, codes = codes)
        assertEquals(404 to ApiErrorCode.EDITION_NOT_FOUND, exception.status.value to exception.code)
    }

    @Test
    fun startsNoCallAfterTheLimitOfTheRequest() = runTest {
        val exception = assertFailsWith<ApiException> {
            withRequestLimit(13.seconds, testTimeSource) {
                delay(13.seconds)
                grpcCall<Unit> { error("The call started.") }
            }
        }
        assertEquals(504, exception.status.value)
    }

    @Test
    fun limitsCallByTheTimeThatTheRequestHasLeft() = runTest {
        assertFailsWith<ApiException> {
            withRequestLimit(13.seconds, testTimeSource) {
                grpcCall { delay(9.seconds) }
                grpcCall { delay(9.seconds) }
            }
        }
        assertEquals(13.seconds, currentTime.milliseconds)
    }

    @Test
    fun limitsOnlyFirstMessageOfStreamByRequest() = runTest {
        val slow = flow {
            repeat(3) {
                delay(9.seconds)
                emit(it)
            }
        }
        val messages = withRequestLimit(13.seconds, testTimeSource) {
            grpcStream(slow) { next -> List(4) { next() } }
        }
        assertEquals(listOf(0, 1, 2, null), messages)

        assertFailsWith<ApiException> {
            withRequestLimit(8.seconds, testTimeSource) { grpcStream(slow) { next -> next() } }
        }
    }

    @Test
    fun limitsEachMessageOfStream() = runTest {
        val stopped = flow {
            emit(1)
            awaitCancellation()
        }
        val exception = assertFailsWith<ApiException> { grpcStream(stopped) { next -> listOf(next(), next()) } }
        assertEquals(504, exception.status.value)
        assertEquals(10.seconds, currentTime.milliseconds)
    }

    @Test
    fun limitsTime() = runTest {
        val exception = assertFailsWith<ApiException> { grpcCall<Unit> { awaitCancellation() } }
        assertEquals(504, exception.status.value)
        assertEquals(10.seconds, currentTime.milliseconds)
    }
}
