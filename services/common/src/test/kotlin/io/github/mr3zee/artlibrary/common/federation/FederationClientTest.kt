package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesRequest
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesResponse
import io.github.mr3zee.artlibrary.federation.v1.InstanceService
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryService
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.grpc.CallOptions
import io.grpc.ClientInterceptors
import io.grpc.Metadata
import io.grpc.MethodDescriptor
import io.grpc.Status
import io.opentelemetry.api.trace.propagation.W3CTraceContextPropagator
import io.opentelemetry.context.Context
import io.opentelemetry.context.propagation.ContextPropagators
import io.opentelemetry.sdk.OpenTelemetrySdk
import io.opentelemetry.sdk.trace.ReadWriteSpan
import io.opentelemetry.sdk.trace.ReadableSpan
import io.opentelemetry.sdk.trace.SdkTracerProvider
import io.opentelemetry.sdk.trace.SpanProcessor
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.rpc.grpc.trailers
import kotlinx.rpc.grpc.status
import kotlinx.rpc.withService
import java.io.InputStream
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds

/** The client for other instances, with the server of another instance behind a reverse proxy. */
class FederationClientTest {
    private val request = ReadSharedLibraryRequest { readerUserName = "kim" }

    private fun <T> visit(
        instance: TestInstance = TestInstance(),
        signer: CallSigner = TestSigner(),
        limits: (String) -> CallLimits = FederationLimits::of,
        change: (ProxiedAnswer) -> ProxiedAnswer? = { it },
        block: suspend (SharedLibraryService, InstanceService) -> T,
    ): T = instance.use {
        TlsProxy(instance.port, change = change).use { proxy ->
            withClient(testClient(proxy.port, limits = limits), signer) {
                block(it.withService<SharedLibraryService>(), it.withService<InstanceService>())
            }
        }
    }

    @Test
    fun readsSignedAnswersThroughAProxy() {
        val signer = TestSigner()
        val instance = TestInstance()
        visit(instance, signer) { library, other ->
            val parts = library.readSharedLibrary(request).toList().map { it.part }
            assertEquals(listOf(0, 1, 2), parts.map { assertIs<ReadSharedLibraryResponse.Part.Start>(it).value.firstItem })
            assertEquals(listOf("x"), other.getCapabilities(GetCapabilitiesRequest {}).features)
        }
        assertEquals(2, signer.signed.size)
        for ((signed, received) in signer.signed.zip(instance.guard.calls)) assertContentEquals(signed, received.message)
    }

    /** Protobuf has no unique encoding. This serializer makes other bytes each time. */
    @Test
    fun sendsTheBytesThatItSigned() = TestInstance().use { instance ->
        val serialized = AtomicInteger()
        val unstable = object : MethodDescriptor.Marshaller<Unit> {
            override fun stream(value: Unit): InputStream =
                byteArrayOf(0x78, serialized.incrementAndGet().toByte()).inputStream()

            override fun parse(stream: InputStream) = stream.close()
        }
        val method = bytesMethod(CAPABILITIES).toBuilder(unstable, unstable).build()
        withPlainChannel(instance.port) { plain ->
            val channel = ClientInterceptors.intercept(plain, SignedCallInterceptor(FederationLimits::of, MemoryBudget(1_000), FederationClock.System))
            val closed = CompletableFuture<Status>()
            val signer = TestSigner()
            runBlocking(signer.asContextElement()) {
                val call = channel.newCall(method, CallOptions.DEFAULT)
                call.start(object : io.grpc.ClientCall.Listener<Unit>() {
                    override fun onClose(status: Status, trailers: Metadata) {
                        closed.complete(status)
                    }
                }, Metadata())
                call.request(2)
                call.sendMessage(Unit)
                call.halfClose()
            }
            assertEquals(Status.Code.OK, closed.get(10, TimeUnit.SECONDS).code)
            assertEquals(1, serialized.get())
            assertContentEquals(signer.signed.single(), instance.guard.calls.single().message)
        }
    }

    @Test
    fun givesSignedErrorsWithTheirTrailers() {
        val error = FederationException(FederationError.NOT_FRIENDS)
        val services = TestServices(capabilities = { throw error }, library = flow { throw error })
        visit(TestInstance(services = services)) { library, other ->
            val failures = listOf(
                failure { library.readSharedLibrary(request).toList() },
                failure { other.getCapabilities(GetCapabilitiesRequest {}) },
            )
            for (failure in failures) {
                assertEquals(Status.Code.NOT_FOUND, failure.status.code)
                assertNull(failure.status.description)
                assertEquals("NOT_FRIENDS", failure.trailers?.get(FederationMetadata.REASON))
            }
        }
    }

    /** Each change must fail, and no message may reach the code. */
    @Test
    fun rejectsChangedAnswers() {
        fun ProxiedAnswer.with(
            messages: List<ByteArray> = this.messages,
            status: Status = this.status,
            change: Metadata.() -> Unit = {},
        ) = ProxiedAnswer(messages, status, Metadata().also { it.merge(trailers); it.change() })

        val changes = mapOf<String, (ProxiedAnswer) -> ProxiedAnswer?>(
            "cut connection" to { null },
            "no signature" to { a -> a.with { discardAll(FederationMetadata.RESPONSE_SIGNATURE) } },
            "no trailers" to { a -> ProxiedAnswer(a.messages, a.status, Metadata()) },
            "two signatures" to { a ->
                a.with { put(FederationMetadata.RESPONSE_SIGNATURE, get(FederationMetadata.RESPONSE_SIGNATURE)!!) }
            },
            "changed message" to { a -> a.with(a.messages.mapIndexed { i, m -> if (i == 1) m + byteArrayOf(0x78, 1) else m }) },
            "other order" to { a -> a.with(a.messages.reversed()) },
            "removed message" to { a -> a.with(a.messages.dropLast(1)) },
            "removed first message" to { a -> a.with(a.messages.drop(1)) },
            "added message" to { a -> a.with(a.messages + ByteArray(0)) },
            "joined messages" to { a -> a.with(listOf(a.messages[0] + a.messages[1], a.messages[2])) },
            "other status" to { a -> a.with(status = Status.NOT_FOUND) },
            "added reason" to { a -> a.with { put(FederationMetadata.REASON, "NOT_FRIENDS") } },
        )
        for ((name, change) in changes) {
            visit(change = change) { library, _ ->
                val seen = mutableListOf<ReadSharedLibraryResponse>()
                val answer = unverified { library.readSharedLibrary(request).collect { seen += it } }
                assertEquals(emptyList(), seen, name)
                if (name == "other status") assertEquals(Status.Code.NOT_FOUND, answer.status.code)
            }
        }
    }

    @Test
    fun rejectsChangedUnaryAnswers() {
        val changes = listOf<(ProxiedAnswer) -> ProxiedAnswer?>(
            { null },
            { ProxiedAnswer(it.messages, it.status, Metadata()) },
            { ProxiedAnswer(listOf(GET_FEATURE_Y), it.status, it.trailers) },
            { ProxiedAnswer(emptyList(), Status.NOT_FOUND, it.trailers) },
        )
        for (change in changes) visit(change = change) { _, other ->
            unverified { other.getCapabilities(GetCapabilitiesRequest {}) }
        }
    }

    @Test
    fun rejectsAnotherKey() {
        val signer = TestSigner(expectedKey = InstanceKey.generate().publicKey)
        visit(signer = signer) { library, _ -> unverified { library.readSharedLibrary(request).toList() } }
    }

    @Test
    fun givesUnsignedErrorsAsUnverified() {
        val trailers = Metadata().apply { put(FederationMetadata.REASON, "CLOCK_SKEW") }
        val guard = TestGuard { GuardDecision.Reject(Status.UNAUTHENTICATED, trailers) }
        visit(TestInstance(guard)) { _, other ->
            val answer = unverified { other.getCapabilities(GetCapabilitiesRequest {}) }
            assertEquals(Status.Code.UNAUTHENTICATED, answer.status.code)
            assertEquals("CLOCK_SKEW", answer.trailers.get(FederationMetadata.REASON))
        }
    }

    @Test
    fun rejectsAnswersAboveTheLimits() {
        fun library(messages: Int, padding: Int) =
            TestInstance(
                services = TestServices(library = flow { repeat(messages) { emit(TestServices.message(it, padding)) } }),
                limits = { FederationLimits.of(it).copy(answerBytes = Long.MAX_VALUE, answerMessages = Int.MAX_VALUE) },
            )

        fun check(messages: Int, padding: Int, limits: (String) -> CallLimits = FederationLimits::of): Int? =
            visit(library(messages, padding), limits = limits) { library, _ ->
                try {
                    library.readSharedLibrary(request).toList().size
                } catch (e: kotlinx.rpc.grpc.GrpcStatusException) {
                    assertEquals(Status.Code.RESOURCE_EXHAUSTED, assertIs<UnverifiedAnswerException>(e.status.cause).status.code)
                    null
                }
            }
        assertEquals(1, check(messages = 1, padding = 1024 * 1024 - 100))
        visit(change = { a -> ProxiedAnswer(listOf(ByteArray(1024 * 1024 + 1)), a.status, a.trailers) }) { library, _ ->
            assertEquals(Status.Code.RESOURCE_EXHAUSTED, unverified { library.readSharedLibrary(request).toList() }.status.code)
        }
        // One page of a library.
        assertEquals(10, check(messages = 10, padding = 100_000))
        assertNull(check(messages = 11, padding = 100_000))
        assertEquals(64, check(messages = 64, padding = 0))
        assertNull(check(messages = 65, padding = 0))
    }

    @Test
    fun endsCallsAtTheTimeLimitOfTheClient() {
        val services = TestServices(capabilities = { awaitCancellation() })
        val limits = { method: String -> FederationLimits.of(method).copy(time = 700.milliseconds) }
        visit(TestInstance(services = services), limits = limits) { _, other ->
            assertEquals(Status.Code.DEADLINE_EXCEEDED, unverified { other.getCapabilities(GetCapabilitiesRequest {}) }.status.code)
        }
    }

    @Test
    fun cancelsTheHandlerOfTheOtherInstance() {
        val started = CompletableFuture<Unit>()
        val canceled = CompletableFuture<Unit>()
        val services = TestServices(library = flow {
            emit(TestServices.message(1))
            started.complete(Unit)
            try {
                awaitCancellation()
            } finally {
                canceled.complete(Unit)
            }
        })
        visit(TestInstance(services = services)) { library, _ ->
            kotlinx.coroutines.coroutineScope {
                val visit = launch { library.readSharedLibrary(request).toList() }
                while (!started.isDone) delay(10)
                visit.cancel()
                visit.join()
            }
            canceled.get(5, TimeUnit.SECONDS)
        }
    }

    @Test
    fun needsASigner() = TestInstance().use { instance ->
        TlsProxy(instance.port).use { proxy ->
            val client = testClient(proxy.port)
            assertFailsWith<IllegalStateException> {
                runBlocking { client.withService<InstanceService>().getCapabilities(GetCapabilitiesRequest {}) }
            }
            client.shutdownNow()
        }
        assertEquals(emptyList(), instance.guard.calls)
    }

    /** One connection serves friendships with different keys. */
    @Test
    fun usesTheSignerOfEachCall() = visit { library, other ->
        withContext(TestSigner(InstanceKey.generate().publicKey).asContextElement()) {
            unverified { library.readSharedLibrary(request).toList() }
        }
        assertEquals(3, library.readSharedLibrary(request).toList().size)
        assertEquals(GetCapabilitiesResponse { features = listOf("x") }.features, other.getCapabilities(GetCapabilitiesRequest {}).features)
    }

    @Test
    fun sendsNoTraceToOtherInstances() {
        val spans = AtomicInteger()
        val counter = object : SpanProcessor {
            override fun onStart(parentContext: Context, span: ReadWriteSpan) {
                spans.incrementAndGet()
            }

            override fun isStartRequired() = true
            override fun onEnd(span: ReadableSpan) = Unit
            override fun isEndRequired() = false
        }
        val telemetry = OpenTelemetrySdk.builder()
            .setTracerProvider(SdkTracerProvider.builder().addSpanProcessor(counter).build())
            .setPropagators(ContextPropagators.create(W3CTraceContextPropagator.getInstance())).build()
        TestInstance().use { instance ->
            TlsProxy(instance.port).use { proxy ->
                withClient(testClient(proxy.port, telemetry = telemetry)) {
                    it.withService<InstanceService>().getCapabilities(GetCapabilitiesRequest {})
                }
            }
            val headers = instance.guard.calls.single().headers
            assertTrue("traceparent" !in headers.keys(), headers.keys().toString())
            assertEquals(1, spans.get())
        }
    }

    private companion object {
        /** `GetCapabilitiesResponse` with the feature `y`. */
        val GET_FEATURE_Y = byteArrayOf(0x0A, 1, 'y'.code.toByte())
    }
}
