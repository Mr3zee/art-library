package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.asException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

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
    fun usesCodeOfTheCall() {
        val codes = mapOf(GrpcStatusCode.NOT_FOUND to ApiErrorCode.EDITION_NOT_FOUND)
        val exception = failure(GrpcStatusCode.NOT_FOUND, codes = codes)
        assertEquals(404 to ApiErrorCode.EDITION_NOT_FOUND, exception.status.value to exception.code)
    }

    @Test
    fun startsNoCallAfterTheLimitOfTheRequest() {
        val exception = assertFailsWith<ApiException> {
            runBlocking {
                withRequestLimit(10.milliseconds) {
                    delay(20.milliseconds)
                    grpcCall<Unit> { error("The call started.") }
                }
            }
        }
        assertEquals(504, exception.status.value)
    }

    @Test
    fun limitsOnlyFirstMessageOfStreamByRequest() = runBlocking {
        val slow = flow {
            emit(1)
            delay(200.milliseconds)
            emit(2)
        }
        val messages = withRequestLimit(100.milliseconds) {
            grpcStream(slow) { next -> listOf(next(), next(), next()) }
        }
        assertEquals(listOf(1, 2, null), messages)

        for (stream in listOf(flow { delay(1.seconds).also { emit(1) } }, slow)) {
            val exception = assertFailsWith<ApiException> {
                grpcStream(stream, timeout = 50.milliseconds) { next -> listOf(next(), next()) }
            }
            assertEquals(504, exception.status.value)
        }
    }

    @Test
    fun limitsTime() {
        val exception = assertFailsWith<ApiException> {
            runBlocking { grpcCall<Unit>(timeout = 10.milliseconds) { awaitCancellation() } }
        }
        assertEquals(504, exception.status.value)
    }
}
