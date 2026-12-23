package io.github.mr3zee.artlibrary.common

import io.grpc.CallOptions
import io.grpc.ClientCall
import io.grpc.ConnectivityState
import io.grpc.ManagedChannel
import io.grpc.Metadata
import io.grpc.MethodDescriptor
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import kotlinx.rpc.registerService
import kotlinx.rpc.withService
import java.io.InputStream
import java.util.concurrent.TimeUnit
import org.junit.jupiter.api.Tag
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource

class ReconnectingChannelTest {
    private class FakeChannel(var state: ConnectivityState) : ManagedChannel() {
        /** `reset` and `call` in the order of the calls. */
        val events = mutableListOf<String>()

        override fun getState(requestConnection: Boolean) = state

        override fun resetConnectBackoff() {
            events += "reset"
        }

        override fun <Request, Response> newCall(
            method: MethodDescriptor<Request, Response>,
            options: CallOptions,
        ): ClientCall<Request, Response> {
            events += "call"
            return object : ClientCall<Request, Response>() {
                override fun start(listener: Listener<Response>, headers: Metadata) = Unit
                override fun request(count: Int) = Unit
                override fun cancel(message: String?, cause: Throwable?) = Unit
                override fun halfClose() = Unit
                override fun sendMessage(message: Request) = Unit
            }
        }

        override fun authority() = "test"
        override fun shutdown() = this
        override fun shutdownNow() = this
        override fun isShutdown() = false
        override fun isTerminated() = false
        override fun awaitTermination(timeout: Long, unit: TimeUnit) = true
    }

    private object Bytes : MethodDescriptor.Marshaller<ByteArray> {
        override fun stream(value: ByteArray): InputStream = value.inputStream()
        override fun parse(stream: InputStream): ByteArray = stream.readBytes()
    }

    private val method = MethodDescriptor.newBuilder(Bytes, Bytes)
        .setType(MethodDescriptor.MethodType.UNARY)
        .setFullMethodName("test/Call")
        .build()

    @Test
    fun callConnectsAgainOnlyAfterFailure() {
        for (state in ConnectivityState.entries) {
            val channel = FakeChannel(state)
            ReconnectingChannel(channel).newCall(method, CallOptions.DEFAULT)
            val expected = if (state == ConnectivityState.TRANSIENT_FAILURE) listOf("reset", "call") else listOf("call")
            assertEquals(expected, channel.events, "$state")
        }
    }

    @Test
    @Tag("timing")
    fun clientWorksSoonAfterLongOutage() {
        fun server(port: Int) = grpcServer(LOOPBACK, port, OpenTelemetry.noop()) {
            services { registerService<Health> { HealthService(isReady = { true }) } }
        }.start()

        val first = server(port = 0)
        val port = first.port
        val client = grpcClient("$LOOPBACK:$port", OpenTelemetry.noop())
        try {
            runBlocking {
                val health = client.withService<Health>()
                health.check(HealthCheckRequest {})
                first.shutdownNow()
                first.awaitTermination(60.seconds)
                // After 10 seconds, the pause of grpc-java between two connections is about 6 seconds.
                val outageEnd = TimeSource.Monotonic.markNow() + 10.seconds
                while (outageEnd.hasNotPassedNow()) {
                    val failure = assertFailsWith<GrpcStatusException> { health.check(HealthCheckRequest {}) }
                    assertEquals(GrpcStatusCode.UNAVAILABLE, failure.status.statusCode)
                    delay(100.milliseconds)
                }

                val second = server(port)
                try {
                    withTimeout(3.seconds) {
                        while (true) {
                            try {
                                health.check(HealthCheckRequest {})
                                break
                            } catch (_: GrpcStatusException) {
                                delay(10.milliseconds)
                            }
                        }
                    }
                } finally {
                    second.shutdownNow()
                }
            }
        } finally {
            client.shutdownNow()
        }
    }
}
