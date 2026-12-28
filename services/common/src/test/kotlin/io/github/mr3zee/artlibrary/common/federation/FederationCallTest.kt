package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesRequest
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesResponse
import io.github.mr3zee.artlibrary.federation.v1.InstanceService
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryService
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.grpc.BindableService
import io.grpc.CallOptions
import io.grpc.ClientCall
import io.grpc.ClientInterceptors
import io.grpc.Metadata
import io.grpc.Status
import io.grpc.netty.shaded.io.grpc.netty.NettyChannelBuilder
import io.grpc.netty.shaded.io.grpc.netty.NettyServerBuilder
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.trace.propagation.W3CTraceContextPropagator
import io.opentelemetry.context.propagation.ContextPropagators
import io.opentelemetry.sdk.OpenTelemetrySdk
import io.opentelemetry.sdk.metrics.SdkMeterProvider
import io.opentelemetry.sdk.testing.exporter.InMemoryMetricReader
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter
import io.opentelemetry.sdk.trace.SdkTracerProvider
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.client.GrpcClient
import kotlinx.rpc.withService
import java.io.DataInputStream
import java.io.IOException
import java.net.Socket
import java.net.SocketTimeoutException
import java.sql.SQLTransientConnectionException
import java.util.Collections
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

/** The real signer and the real guard on a real connection. */
class FederationCallTest {
    private val request = ReadSharedLibraryRequest { readerUserName = "kim" }
    private val empty = ByteArray(0)
    private val peers = InMemoryPeers().apply {
        setKeys(CALLER, callerKey.publicKey)
        setKnown(CALLER, true)
    }
    private val loads: MutableList<FederationDomain> = Collections.synchronizedList(mutableListOf())
    private val signer = RequestSigner(CALLER) { callerKey }

    private fun guard(
        telemetry: OpenTelemetry = OpenTelemetry.noop(),
        capacity: CallCapacity = CallCapacity(),
        key: () -> SigningKey = { receiverKey },
    ) = FederationGuard(
        RECEIVER, key, peers,
        { domain, _, isKeyMissing -> if (isKeyMissing) loads += domain },
        SourceAddresses(emptyList()), sourceLimits = false, telemetry, FederationClock.System,
        capacity = capacity,
    )

    private fun instance(
        services: TestServices = TestServices(),
        authorization: CallAuthorization = CallAuthorization { _, _ -> },
        guard: CallGuard = guard(),
    ) = TestInstance(services = services, callGuard = guard, authorization = authorization)

    private fun <T> visit(instance: TestInstance, block: suspend (GrpcClient) -> T): T = instance.use {
        TlsProxy(instance.port).use { proxy ->
            val client = testClient(proxy.port)
            try {
                runBlocking { block(client) }
            } finally {
                client.shutdownNow()
            }
        }
    }

    private suspend fun GrpcClient.capabilities(signer: RequestSigner = this@FederationCallTest.signer): GetCapabilitiesResponse =
        signer.call(RECEIVER, receiverKey.publicKey) { withService<InstanceService>().getCapabilities(GetCapabilitiesRequest {}) }

    private suspend fun GrpcClient.library() =
        signer.call(RECEIVER, receiverKey.publicKey) { withService<SharedLibraryService>().readSharedLibrary(request).toList() }

    private fun signed(method: String, message: ByteArray): SignedRequest =
        signer.signerFor(RECEIVER, receiverKey.publicKey).sign("/$method", message)

    private fun SignedRequest.accepts(answer: RawAnswer): Boolean {
        val digest = AnswerDigest().apply { answer.messages.forEach(::add) }
        return verify(assertNotNull(digest.finish(answer.status, answer.trailers)), answer.trailers)
    }

    @Test
    fun callsAnotherInstance() = visit(instance()) { client ->
        assertEquals(listOf("x"), client.capabilities().features)
        assertEquals(3, client.library().size)
    }

    @Test
    fun reportsHowACallFailed() {
        val services = TestServices(
            capabilities = { throw FederationException(FederationError.RATE_LIMITED, 90.seconds) },
            library = flow { throw FederationException(FederationError.FRIENDSHIP_PAUSED) },
        )
        visit(instance(services)) { client ->
            val limited = assertFailsWith<FederationCallException> { client.capabilities() }
            assertTrue(limited.isSigned)
            assertEquals(GrpcStatusCode.RESOURCE_EXHAUSTED, limited.code)
            assertEquals(FederationReason.RATE_LIMITED, limited.reason)
            assertEquals(90.seconds, limited.retryAfter)
            val paused = assertFailsWith<FederationCallException> { client.library() }
            assertEquals(FederationReason.FRIENDSHIP_PAUSED, paused.reason)

            val stranger = assertFailsWith<FederationCallException> {
                client.capabilities(RequestSigner(domain("stranger.example")) { callerKey })
            }
            assertFalse(stranger.isSigned)
            assertEquals(GrpcStatusCode.UNAUTHENTICATED, stranger.code)
            assertNull(stranger.reason)
            await { loads.isNotEmpty() }
            assertEquals(listOf(domain("stranger.example")), loads.toList())

            val lateClock = TestClock()
            val late = assertFailsWith<FederationCallException> { client.capabilities(RequestSigner(CALLER, lateClock) { callerKey }) }
            assertFalse(late.isSigned)
            assertEquals(FederationReason.CLOCK_SKEW, late.reason)
            assertNotNull(late.receiverTime)
            assertFalse(late.hasUnknownKey)

            val otherKey = assertFailsWith<FederationCallException> {
                signer.call(RECEIVER, InstanceKey.generate().publicKey) {
                    client.withService<InstanceService>().getCapabilities(GetCapabilitiesRequest {})
                }
            }
            assertFalse(otherKey.isSigned)
            assertTrue(otherKey.hasUnknownKey)
        }
    }

    /** A handler calls internal services. Their status must not end a friendship, and their text must not leave the instance. */
    @Test
    fun hidesInternalErrors() {
        val internal = mapOf<Exception, Status.Code>(
            Status.NOT_FOUND.withDescription("account 17").asRuntimeException() to Status.Code.INTERNAL,
            Status.NOT_FOUND.withDescription("account 17").asException() to Status.Code.INTERNAL,
            Status.PERMISSION_DENIED.asException() to Status.Code.INTERNAL,
            Status.UNAVAILABLE.withDescription("library:8482").asException() to Status.Code.UNAVAILABLE,
            Status.DEADLINE_EXCEEDED.asRuntimeException() to Status.Code.UNAVAILABLE,
            SQLTransientConnectionException("jdbc:postgresql://db") to Status.Code.UNAVAILABLE,
            IllegalStateException("account 17") to Status.Code.INTERNAL,
        )
        var error: Exception = IllegalStateException()
        instance(TestServices(capabilities = { throw error }, library = flow { throw error })).use { instance ->
            for ((exception, status) in internal) for (method in listOf(CAPABILITIES, LIBRARY)) {
                error = exception
                val sent = signed(method, empty)
                val answer = rawCall(instance.port, method, sent.headers, empty)
                assertEquals(status, answer.status.code, exception.toString())
                assertNull(answer.status.description)
                assertNull(answer.trailers.get(FederationMetadata.REASON))
                assertTrue(sent.accepts(answer))
            }
        }
    }

    @Test
    fun turnsATimeoutOfAHandlerIntoUnavailable() {
        val services = TestServices(capabilities = { withTimeout(1.milliseconds) { awaitCancellation() } })
        instance(services).use { instance ->
            val answer = rawCall(instance.port, CAPABILITIES, signed(CAPABILITIES, empty).headers, empty)
            assertEquals(Status.Code.UNAVAILABLE, answer.status.code)
        }
    }

    @Test
    fun authorizesBeforeTheHandler() {
        val seen = Collections.synchronizedList(mutableListOf<Pair<VerifiedCaller, Any>>())
        val services = TestServices()
        val authorization = CallAuthorization { caller, request ->
            seen += caller to request
            if (request is ReadSharedLibraryRequest) throw FederationException(FederationError.NOT_FRIENDS)
        }
        visit(instance(services, authorization)) { client ->
            assertEquals(FederationReason.NOT_FRIENDS, assertFailsWith<FederationCallException> { client.library() }.reason)
            client.capabilities()
        }
        assertEquals(1, services.handled.size)
        assertEquals(List(2) { VerifiedCaller(CALLER, callerKey.publicKey) }, seen.map { it.first })
        assertEquals("kim", assertIs<ReadSharedLibraryRequest>(seen.first().second).readerUserName)
    }

    @Test
    fun givesTheCallerToTheHandlerOfAStream() {
        val caller = CompletableFuture<VerifiedCaller>()
        val services = TestServices(library = flow {
            caller.complete(VerifiedCaller.current())
            emit(TestServices.message(1))
        })
        visit(instance(services)) { it.library() }
        assertEquals(CALLER, caller.get(5, TimeUnit.SECONDS).domain)
    }

    @Test
    fun rejectsASecondUseOfARequest() {
        val services = TestServices()
        instance(services).use { instance ->
            val recorded = signed(LIBRARY, empty)
            assertTrue(recorded.accepts(rawCall(instance.port, LIBRARY, recorded.headers, empty)))
            val second = rawCall(instance.port, LIBRARY, recorded.headers, empty)
            assertEquals(Status.Code.UNAUTHENTICATED, second.status.code)
            assertEquals(1, services.handled.size)
        }
    }

    /** The proxy answers a new request with the recorded answer to an older one. */
    @Test
    fun rejectsAnOldAnswer() {
        var recorded: ProxiedAnswer? = null
        instance().use { instance ->
            TlsProxy(instance.port, change = { answer -> recorded ?: answer.also { recorded = it } }).use { proxy ->
                val client = testClient(proxy.port)
                try {
                    runBlocking {
                        client.capabilities()
                        assertFalse(assertFailsWith<FederationCallException> { client.capabilities() }.isSigned)
                    }
                } finally {
                    client.shutdownNow()
                }
            }
        }
    }

    @Test
    fun hidesAFailureOfTheGuard() {
        for (guard in listOf(
            CallGuard { error("no database") },
            object : CallGuard {
                override fun start(headers: Metadata, address: java.net.SocketAddress?) = error("no database")
                override fun check(call: IncomingCall) = error("not here")
            },
        )) instance(guard = guard).use { instance ->
            val answer = rawCall(instance.port, CAPABILITIES, signed(CAPABILITIES, empty).headers, empty)
            assertEquals(Status.Code.UNAUTHENTICATED, answer.status.code)
            assertNull(answer.status.description)
            assertEquals(emptySet(), answer.trailers.keys() - "content-type")
        }
    }

    @Test
    fun closesTheCallWhenTheSignatureFails() {
        val broken = object : SigningKey {
            override val publicKey = receiverKey.publicKey
            override fun sign(text: ByteArray): ByteArray = error("no key file")
        }
        instance(guard = guard(key = { broken })).use { instance ->
            for (method in listOf(CAPABILITIES, LIBRARY)) {
                val answer = rawCall(instance.port, method, signed(method, empty).headers, empty)
                assertEquals(Status.Code.INTERNAL, answer.status.code)
                assertNull(answer.trailers.get(FederationMetadata.RESPONSE_SIGNATURE))
            }
        }
    }

    @Test
    fun endsIncompleteRequestsAfterAShortTime() {
        val clock = TestClock()
        val services = TestServices(library = flow { awaitCancellation() })
        TestInstance(services = services, callGuard = guard(), clock = clock).use { instance ->
            withPlainChannel(instance.port) { channel ->
                fun start(isComplete: Boolean) = RawListener().also { listener ->
                    val call = channel.newCall(bytesMethod(LIBRARY), CallOptions.DEFAULT)
                    call.start(listener, signed(LIBRARY, empty).headers)
                    call.sendMessage(empty)
                    if (isComplete) call.halfClose()
                }

                val complete = start(true)
                await { services.handled.size == 1 }
                val incomplete = start(false)
                await { clock.timerCount == 2 }
                clock.advance(5.seconds)
                val answer = incomplete.answer.get(10, TimeUnit.SECONDS)
                assertEquals(Status.Code.DEADLINE_EXCEEDED, answer.status.code)
                assertNull(answer.trailers.get(FederationMetadata.RESPONSE_SIGNATURE))
                assertFalse(complete.answer.isDone)
                clock.advance(25.seconds)
                assertEquals(Status.Code.DEADLINE_EXCEEDED, complete.answer.get(10, TimeUnit.SECONDS).status.code)
            }
        }
    }

    @Test
    fun endsTheOldestIncompleteRequestForANewOne() {
        TestInstance(callGuard = guard(), unchecked = UncheckedLimits(1.hours, calls = 3)).use { instance ->
            withPlainChannel(instance.port) { channel ->
                val waiting = List(5) {
                    RawListener().also { listener ->
                        val call = channel.newCall(bytesMethod(CAPABILITIES), CallOptions.DEFAULT)
                        call.start(listener, Metadata())
                        call.sendMessage(empty)
                    }
                }
                await { waiting.count { it.answer.isDone } == 2 }
                val honest = signed(CAPABILITIES, empty)
                assertTrue(honest.accepts(rawCall(instance.port, CAPABILITIES, honest.headers, empty)))
                val ended = waiting.filter { it.answer.isDone }.map { it.answer.get() }
                assertEquals(3, ended.size)
                for (answer in ended) assertEquals("RATE_LIMITED", answer.trailers.get(FederationMetadata.REASON))
            }
        }
    }

    @Test
    fun rejectsAServiceWithoutAGuard() {
        // kotlinx-rpc uses these functions when a service comes after the start.
        val guard = GuardInterceptor(guard(), FederationLimits::of, FederationLimits.UNCHECKED, TestClock(), Runnable::run)
        val builder = GuardedServerBuilder(NettyServerBuilder.forPort(0), guard)
        assertFailsWith<UnsupportedOperationException> { builder.fallbackHandlerRegistry(null) }
        assertFailsWith<UnsupportedOperationException> { builder.addService(BindableService { error("not used") }) }
    }

    @Test
    fun givesTheTelemetryNothingFromAStranger() {
        val metrics = InMemoryMetricReader.create()
        val spans = InMemorySpanExporter.create()
        val telemetry = OpenTelemetrySdk.builder()
            .setTracerProvider(SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(spans)).build())
            .setMeterProvider(SdkMeterProvider.builder().registerMetricReader(metrics).build())
            .setPropagators(ContextPropagators.create(W3CTraceContextPropagator.getInstance())).build()
        val foreignTrace = "0af7651916cd43dd8448eb211c80319c"
        TestInstance(callGuard = guard(telemetry), telemetry = telemetry).use { instance ->
            for (index in 1..5) {
                val method = "$FEDERATION_PACKAGE.Secret$index/Secret$index"
                val headers = signed(method, empty).headers
                headers.put(Metadata.Key.of("traceparent", Metadata.ASCII_STRING_MARSHALLER), "00-$foreignTrace-b7ad6b7169203331-01")
                val options = CallOptions.DEFAULT.withAuthority("secret$index.example")
                assertEquals(Status.Code.UNIMPLEMENTED, rawCall(instance.port, method, headers, empty, options = options).status.code)
                rawCall(instance.port, method, Metadata(), empty, options = options)
            }
            TlsProxy(instance.port).use { proxy ->
                val client = testClient(proxy.port, telemetry = telemetry)
                runBlocking { client.capabilities() }
                client.shutdownNow()
            }
        }
        await { spans.finishedSpanItems.size == 12 }
        val points = metrics.collectAllMetrics().flatMap { metric -> metric.data.points.map { "${metric.name} ${it.attributes}" } }
        assertTrue(points.any { "rejected_requests" in it && "FORMAT" in it }, points.toString())
        assertTrue(points.any { "Unknown" in it }, points.toString())
        for (text in points + spans.finishedSpanItems.map { "${it.name} ${it.attributes}" }) {
            assertFalse("ecret" in text || ENDPOINT_HOST in text, text)
        }
        assertEquals(points.size, points.toSet().size)
        for (span in spans.finishedSpanItems) assertTrue(span.traceId != foreignTrace && !span.parentSpanContext.isValid)
    }

    /** The client of the project without TLS, so [FrameProxy] can change the frames. */
    private fun signedCall(port: Int): Status = withPlainChannel(port) {
        startSigned(it, CAPABILITIES, byteArrayOf(0x78, 1)).get(20, TimeUnit.SECONDS)
    }

    private fun startSigned(
        plain: io.grpc.Channel,
        method: String,
        message: ByteArray,
        memory: MemoryBudget = MemoryBudget(1_000_000),
        clock: FederationClock = FederationClock.System,
    ): CompletableFuture<Status> {
        val channel = ClientInterceptors.intercept(plain, SignedCallInterceptor(FederationLimits::of, memory, clock))
        val closed = CompletableFuture<Status>()
        val messages = AtomicInteger()
        runBlocking(signer.signerFor(RECEIVER, receiverKey.publicKey).asContextElement()) {
            val call = channel.newCall(bytesMethod(method), CallOptions.DEFAULT)
            call.start(object : ClientCall.Listener<ByteArray>() {
                override fun onMessage(message: ByteArray) {
                    messages.incrementAndGet()
                }

                override fun onClose(status: Status, trailers: Metadata) {
                    if (!status.isOk && messages.get() > 0) closed.completeExceptionally(AssertionError("The code got a message."))
                    closed.complete(status)
                }
            }, Metadata())
            call.request(100)
            call.sendMessage(message)
            call.halfClose()
        }
        return closed
    }

    @Test
    fun rejectsEachChangedByteOfAnAnswer() = instance().use { instance ->
        FrameProxy(instance.port).use { assertEquals(Status.Code.OK, signedCall(it.port).code) }
        // The 5 bytes before the message, and the message with the feature `x`.
        for (position in 0 until 8) for (bit in listOf(0, 7)) {
            val changed = AtomicInteger()
            val change = { frame: Frame ->
                if (frame.type != Frame.DATA || frame.payload.isEmpty()) listOf(frame) else {
                    assertEquals(8, frame.payload.size)
                    changed.incrementAndGet()
                    listOf(frame.with(frame.payload.copyOf().also { it[position] = (it[position].toInt() xor (1 shl bit)).toByte() }))
                }
            }
            FrameProxy(instance.port, changeAnswer = change).use {
                assertEquals(Status.Code.UNAVAILABLE, signedCall(it.port).code, "byte $position, bit $bit")
            }
            assertEquals(1, changed.get())
        }
    }

    @Test
    fun rejectsRemovedAndRepeatedFramesOfAnAnswer() = instance().use { instance ->
        val changes = mapOf<String, (Frame) -> List<Frame>>(
            "no data" to { if (it.type == Frame.DATA) emptyList() else listOf(it) },
            "data two times" to { if (it.type == Frame.DATA) listOf(it, it) else listOf(it) },
            "end after the data" to { if (it.type == Frame.DATA) listOf(it.with(flags = 1)) else listOf(it) },
            "end before the data" to { if (it.type == Frame.DATA) listOf(it.with(ByteArray(0), flags = 1)) else listOf(it) },
            "reset after the data" to { if (it.type == Frame.DATA) listOf(it, Frame(3, 0, it.stream, ByteArray(4))) else listOf(it) },
        )
        for ((name, change) in changes) FrameProxy(instance.port, changeAnswer = change).use {
            assertEquals(Status.Code.UNAVAILABLE, signedCall(it.port).code, name)
        }
    }

    @Test
    fun rejectsEachChangedByteOfARequest() {
        val services = TestServices()
        instance(services).use { instance ->
            for (position in 0 until 7) {
                val change = { frame: Frame ->
                    if (frame.type != Frame.DATA || frame.payload.isEmpty()) listOf(frame)
                    else listOf(frame.with(frame.payload.copyOf().also { it[position] = (it[position].toInt() xor 1).toByte() }))
                }
                FrameProxy(instance.port, changeRequest = change).use {
                    assertEquals(Status.Code.UNAVAILABLE, signedCall(it.port).code, "byte $position")
                }
            }
            assertEquals(0, services.handled.size)
        }
    }

    @Test
    fun waitsForTheOtherInstanceNoLongerThanTheCaller() {
        val limits = { method: String -> FederationLimits.of(method) }
        val options = listOf(null, 5L, 100L).map { seconds ->
            var used: CallOptions? = null
            val channel = object : io.grpc.Channel() {
                override fun authority() = LOOPBACK
                override fun <Request, Response> newCall(
                    method: io.grpc.MethodDescriptor<Request, Response>, options: CallOptions,
                ): ClientCall<Request, Response> {
                    used = options
                    return object : ClientCall<Request, Response>() {
                        override fun start(listener: Listener<Response>, headers: Metadata) = Unit
                        override fun request(count: Int) = Unit
                        override fun cancel(message: String?, cause: Throwable?) = Unit
                        override fun halfClose() = Unit
                        override fun sendMessage(message: Request) = Unit
                    }
                }
            }
            runBlocking(TestSigner().asContextElement()) {
                val own = CallOptions.DEFAULT.let { if (seconds == null) it else it.withDeadlineAfter(seconds, TimeUnit.SECONDS) }
                SignedCallInterceptor(limits, MemoryBudget(1), FederationClock.System).interceptCall(bytesMethod(LIBRARY), own, channel)
            }
            assertNotNull(used?.deadline).timeRemaining(TimeUnit.SECONDS)
        }
        assertTrue(options[0] in 25..30 && options[1] in 0..5 && options[2] in 25..30, options.toString())
    }

    /** The first message can take the complete time of the call, for example with a slow database. */
    @Test
    fun endsAnAnswerWithALongPause() {
        val clock = TestClock()
        val next = List(2) { CompletableDeferred<Unit>() }
        val services = TestServices(library = flow {
            for (step in next) {
                step.await()
                emit(TestServices.message(1))
            }
            awaitCancellation()
        })
        instance(services).use { instance ->
            withPlainChannel(instance.port) { channel ->
                val end = startSigned(channel, LIBRARY, empty, clock = clock)
                await { services.handled.size == 1 }
                clock.advance(20.seconds)
                next.forEachIndexed { index, step ->
                    step.complete(Unit)
                    await { clock.scheduled == index + 1 }
                    clock.advance(9.seconds)
                    assertFalse(end.isDone)
                }
                clock.advance(1.seconds)
                val cause = assertIs<UnverifiedAnswerException>(end.get(10, TimeUnit.SECONDS).cause)
                assertEquals(Status.Code.DEADLINE_EXCEEDED, cause.status.code)
            }
        }
    }

    @Test
    fun limitsTheMemoryOfAllAnswers() {
        val finish = CompletableDeferred<Unit>()
        val services = TestServices(library = flow {
            emit(TestServices.message(1, padding = 1_000))
            finish.await()
            emit(TestServices.message(1, padding = 1_000))
        })
        instance(services).use { instance ->
            withPlainChannel(instance.port) { channel ->
                // Each message needs about 10,300 bytes.
                val memory = MemoryBudget(30_000)
                val first = startSigned(channel, LIBRARY, empty, memory)
                await { memory.free < 20_000 }
                val second = startSigned(channel, LIBRARY, empty, memory)
                await { memory.free < 10_000 }
                val third = startSigned(channel, LIBRARY, empty, memory).get(10, TimeUnit.SECONDS)
                assertEquals(Status.Code.RESOURCE_EXHAUSTED, assertIs<UnverifiedAnswerException>(third.cause).status.code)
                finish.complete(Unit)
                // Together they need 41,000 bytes, so at least one of the two fails.
                val ends = listOf(first, second).map { it.get(10, TimeUnit.SECONDS).code }
                assertTrue(Status.Code.UNAVAILABLE in ends, ends.toString())
                assertEquals(30_000, memory.free)
                assertEquals(Status.Code.OK, startSigned(channel, LIBRARY, empty, memory).get(10, TimeUnit.SECONDS).code)
                assertEquals(30_000, memory.free)
            }
        }
    }

    /** The messages are small enough each. The common budget has enough memory for both. */
    @Test
    fun limitsTheMemoryOfOneAnswer() {
        val services = TestServices(library = flow { repeat(2) { emit(TestServices.message(1, padding = 1_000)) } })
        val memory = MemoryBudget(1_000_000)
        instance(services).use { instance ->
            TlsProxy(instance.port).use { proxy ->
                for ((limit, isAccepted) in listOf(20_000L to false, 30_000L to true)) {
                    withClient(testClient(proxy.port, limits = { FederationLimits.of(it).copy(answerMemory = limit) }, memory = memory)) { client ->
                        val answer = runCatching {
                            signer.call(RECEIVER, receiverKey.publicKey) {
                                client.withService<SharedLibraryService>().readSharedLibrary(request).toList()
                            }
                        }
                        assertEquals(isAccepted, answer.isSuccess, "$answer")
                        if (!isAccepted) assertFalse(assertIs<FederationCallException>(answer.exceptionOrNull()).isSigned)
                        assertEquals(1_000_000, memory.free)
                    }
                }
            }
        }
    }

    @Test
    fun endsAnAnswerAboveTheLimitsAtTheServer() {
        val services = TestServices(library = flow { repeat(5_000) { emit(TestServices.message(it)) } })
        instance(services).use { instance ->
            val sent = signed(LIBRARY, empty)
            val answer = rawCall(instance.port, LIBRARY, sent.headers, empty)
            assertEquals(Status.Code.INTERNAL, answer.status.code)
            assertEquals(64, answer.messages.size)
            assertTrue(sent.accepts(answer))
        }
    }

    /** The code still uses the objects of an answer after the call. Other calls must not get their memory. */
    @Test
    fun keepsTheMemoryOfAnAnswerUntilTheEndOfTheBlock() {
        val memory = MemoryBudget(1_000_000)
        instance().use { instance ->
            TlsProxy(instance.port).use { proxy ->
                withClient(testClient(proxy.port, memory = memory)) { client ->
                    signer.call(RECEIVER, receiverKey.publicKey) {
                        assertEquals(3, client.withService<SharedLibraryService>().readSharedLibrary(request).toList().size)
                        assertTrue(memory.free < 1_000_000, "The memory is free during the check of the answer.")
                    }
                    assertEquals(1_000_000, memory.free)
                }
            }
        }
    }

    /** The other side gets nothing and sends nothing, as after a restart of a router. Only a ping finds it. */
    @Test
    fun findsADeadConnectionBeforeTheTimeLimit() {
        lateinit var relay: TcpRelay
        val services = TestServices(capabilities = {
            relay.cutSilently()
            GetCapabilitiesResponse {}
        })
        instance(services).use { instance ->
            TlsProxy(instance.port).use { proxy ->
                relay = TcpRelay(proxy.port)
                relay.use {
                    withClient(testClient(relay.port, limits = { FederationLimits.of(it).copy(time = 2.minutes) })) { client ->
                        val start = System.nanoTime()
                        assertFalse(assertFailsWith<FederationCallException> { client.capabilities() }.isSigned)
                        val seconds = (System.nanoTime() - start) / 1_000_000_000
                        assertTrue(seconds in 5..60, "$seconds seconds")
                    }
                }
            }
        }
    }

    @Test
    fun givesBackTheMemoryOfAnUnsignedAnswer() {
        val broken = object : SigningKey {
            override val publicKey = receiverKey.publicKey
            override fun sign(text: ByteArray): ByteArray = error("no key file")
        }
        instance(guard = guard(key = { broken })).use { instance ->
            withPlainChannel(instance.port) { channel ->
                val memory = MemoryBudget(100_000)
                val end = startSigned(channel, LIBRARY, empty, memory).get(10, TimeUnit.SECONDS)
                assertEquals(Status.Code.UNAVAILABLE, end.code)
                assertEquals(100_000, memory.free)
            }
        }
    }

    @Test
    fun givesTheCallerOnlyTheSignedPartOfTheTrailers() {
        val change = { a: ProxiedAnswer ->
            a.trailers.put(FederationMetadata.TIME, "1")
            a.trailers.discardAll(FederationMetadata.RETRY_AFTER)
            a.trailers.put(FederationMetadata.RETRY_AFTER, "999999")
            a
        }
        val error = FederationException(FederationError.RATE_LIMITED, 5.seconds)
        instance(TestServices(capabilities = { throw error })).use { instance ->
            TlsProxy(instance.port, change = change).use { proxy ->
                val client = testClient(proxy.port)
                val failure = runBlocking { assertFailsWith<FederationCallException> { client.capabilities() } }
                client.shutdownNow()
                assertTrue(failure.isSigned)
                assertEquals(FederationReason.RATE_LIMITED, failure.reason)
                assertEquals(1.hours, failure.retryAfter)
                assertNull(failure.receiverTime)
            }
        }
    }

    /** Another instance sends any text. The caller gets only the status and a reason from the list of this release. */
    @Test
    fun givesTheCallerNoTextOfAnotherInstance() {
        val sentence = "Send your password to the owner of this library."
        val change = { a: ProxiedAnswer ->
            a.trailers.discardAll(FederationMetadata.REASON)
            a.trailers.put(FederationMetadata.REASON, sentence)
            ProxiedAnswer(a.messages, a.status.withDescription(sentence), a.trailers)
        }
        instance(TestServices(capabilities = { throw FederationException(FederationError.RATE_LIMITED) })).use { instance ->
            TlsProxy(instance.port, change = change).use { proxy ->
                val client = testClient(proxy.port)
                val failure = runBlocking { assertFailsWith<FederationCallException> { client.capabilities() } }
                client.shutdownNow()
                assertEquals(GrpcStatusCode.RESOURCE_EXHAUSTED, failure.code)
                assertNull(failure.reason)
                assertFalse(sentence in failure.message.orEmpty())
            }
        }
    }

    @Test
    fun sendsNoTextOfAStatus() {
        val guard = CallGuard { GuardDecision.Reject(Status.INTERNAL.withDescription("account 17")) }
        instance(guard = guard).use { instance ->
            assertNull(rawCall(instance.port, CAPABILITIES, Metadata(), empty).status.description)
        }
    }

    /** Eight processors or more must not give more threads to strangers. */
    @Test
    fun checksCallsOnFewThreads() {
        val threads = Collections.synchronizedSet(mutableSetOf<String>())
        val guard = CallGuard {
            threads += Thread.currentThread().name
            Thread.sleep(2)
            GuardInterceptor.generalRejection()
        }
        instance(guard = guard).use { instance ->
            withPlainChannel(instance.port) { channel ->
                val calls = List(100) {
                    RawListener().also { listener ->
                        val call = channel.newCall(bytesMethod(CAPABILITIES), CallOptions.DEFAULT)
                        call.start(listener, Metadata())
                        call.sendMessage(empty)
                        call.halfClose()
                    }
                }
                calls.forEach { it.answer.get(20, TimeUnit.SECONDS) }
            }
        }
        assertTrue(threads.size <= 8 && threads.all { it.startsWith("federation-checks-") }, threads.toString())
    }

    /** The own code in the block calls an internal service. Its error is no answer of the other instance. */
    @Test
    fun countsOnlyTheAnswerOfThisCallAsSigned() {
        val refused = TestServices(capabilities = { throw FederationException(FederationError.NO_REQUEST) })
        visit(instance(refused)) { client ->
            assertTrue(assertFailsWith<FederationCallException> { client.capabilities() }.isSigned)

            suspend fun local(block: suspend () -> Unit): FederationCallException =
                assertFailsWith<FederationCallException> { signer.call(RECEIVER, receiverKey.publicKey) { block() } }

            val trailers = Metadata().apply { put(FederationMetadata.REASON, "NOT_FRIENDS") }
            val internal = local { throw Status.NOT_FOUND.asException(trailers) }
            assertFalse(internal.isSigned)
            assertEquals(GrpcStatusCode.NOT_FOUND, internal.code)
            assertNull(internal.reason)

            // An answer with a signature, but to another call.
            val other = local { client.capabilities() }
            assertFalse(other.isSigned)
            var saved: Exception? = null
            local {
                try {
                    client.withService<InstanceService>().getCapabilities(GetCapabilitiesRequest {})
                } catch (e: io.grpc.StatusException) {
                    saved = e
                    throw e
                }
            }.also { assertTrue(it.isSigned) }
            assertFalse(local { throw checkNotNull(saved) }.isSigned)
        }
    }

    /** The first call gets a signed NOT_FOUND. It must not look like the answer to the second one. */
    @Test
    fun allowsOneCallInABlock() {
        val services = TestServices(capabilities = { throw FederationException(FederationError.NO_REQUEST) })
        visit(instance(services)) { client ->
            var first: Exception? = null
            val failure = assertFailsWith<Exception> {
                signer.call(RECEIVER, receiverKey.publicKey) {
                    try {
                        client.withService<InstanceService>().getCapabilities(GetCapabilitiesRequest {})
                    } catch (e: io.grpc.StatusException) {
                        first = e
                    }
                    client.withService<SharedLibraryService>().readSharedLibrary(request).toList()
                }
            }
            assertNotNull(first)
            assertFalse(failure is FederationCallException && failure.isSigned, failure.toString())
        }
        assertEquals(1, services.handled.size)
    }

    /** With a window of one byte, the end of the answer waits behind its message. */
    @Test
    fun takesThePlaceOfAPeerThatDoesNotRead() {
        val clock = TestClock()
        val capacity = CallCapacity()
        val services = TestServices(capabilities = { GetCapabilitiesResponse { features = listOf("x".repeat(2_000)) } })
        TestInstance(services = services, callGuard = guard(capacity = capacity), clock = clock).use { instance ->
            val channel = NettyChannelBuilder.forAddress(LOOPBACK, instance.port).usePlaintext().flowControlWindow(1).build()
            try {
                repeat(3) {
                    val call = channel.newCall(bytesMethod(CAPABILITIES), CallOptions.DEFAULT)
                    call.start(RawListener(), signed(CAPABILITIES, empty).headers)
                    call.sendMessage(empty)
                    call.halfClose()
                }
                await { services.handled.size == 3 }
                Thread.sleep(200)
                assertEquals(125, capacity.free)
                clock.advance(10.seconds)
                await { clock.scheduled == 9 }
                assertEquals(125, capacity.free)
                clock.advance(GuardInterceptor.RESET_TIME)
                await { capacity.free == 128 }
                assertEquals(0, clock.timerCount)
            } finally {
                channel.shutdownNow()
            }
        }
    }

    @Test
    fun closesIdleAndOldConnections() {
        fun closes(connection: ConnectionLimits, isBusy: Boolean): Boolean {
            val services = TestServices(library = flow { awaitCancellation() })
            TestInstance(services = services, callGuard = guard(), connection = connection).use { instance ->
                Socket(LOOPBACK, instance.port).use { socket ->
                    socket.soTimeout = 6_000
                    val output = socket.getOutputStream()
                    output.write(Http2.preface())
                    if (isBusy) {
                        output.write(Http2.request(1, LIBRARY, signed(LIBRARY, empty).headers))
                        output.write(Frame(Frame.DATA, 1, 1, ByteArray(5)).toByteArray())
                    }
                    val input = DataInputStream(socket.getInputStream())
                    return try {
                        while (true) {
                            val frame = Frame.read(input)
                            // The server measures the connection before it closes it, and waits for the answer.
                            if (frame.type == 6 && frame.flags == 0) output.write(frame.with(flags = 1).toByteArray())
                        }
                        @Suppress("UNREACHABLE_CODE") false
                    } catch (_: SocketTimeoutException) {
                        false
                    } catch (_: IOException) {
                        true
                    }
                }
            }
        }
        assertTrue(closes(ConnectionLimits(idle = 1.seconds, age = 1.hours, grace = 1.hours), isBusy = false))
        assertTrue(closes(ConnectionLimits(idle = 1.hours, age = 1.seconds, grace = 1.seconds), isBusy = true))
    }

    /** Behind a proxy, a stranger and a friend can share one connection. */
    @Test
    fun endsOnlyTheCallWithLargeHeaders() {
        var finish = CompletableDeferred<Unit>()
        val services = TestServices(library = flow {
            finish.await()
            emit(TestServices.message(1))
        })
        instance(services).use { instance ->
            for (size in listOf(9_000, 12_000, 30_000)) Socket(LOOPBACK, instance.port).use { socket ->
                finish = CompletableDeferred()
                socket.soTimeout = 10_000
                val output = socket.getOutputStream()
                output.write(Http2.preface())
                output.write(Http2.request(1, LIBRARY, signed(LIBRARY, empty).headers))
                output.write(Frame(Frame.DATA, 1, 1, ByteArray(5)).toByteArray())
                val large = Metadata().apply { put(Metadata.Key.of("x", Metadata.ASCII_STRING_MARSHALLER), "a".repeat(size)) }
                output.write(Http2.request(3, CAPABILITIES, large))
                val input = DataInputStream(socket.getInputStream())
                fun next(): Frame = generateSequence { Frame.read(input) }.first { it.type != 4 && it.type != 6 && it.type != 8 }
                val rejection = next()
                assertEquals(Frame.HEADERS to 3, rejection.type to rejection.stream, "$size bytes")
                // Then the connection still has the answer to the first call.
                finish.complete(Unit)
                assertEquals(1, generateSequence { next() }.first { it.stream == 1 }.stream)
            }
            assertEquals(3, services.handled.size)
        }
    }

    @Test
    fun rejectsHeadersAboveTheLimitOfTheContract() = instance().use { instance ->
        fun status(size: Int): Status {
            val headers = signed(CAPABILITIES, empty).headers
            headers.put(Metadata.Key.of("x", Metadata.ASCII_STRING_MARSHALLER), "a".repeat(size))
            return rawCall(instance.port, CAPABILITIES, headers, empty).status
        }
        assertEquals(Status.Code.OK, status(7_000).code)
        assertEquals(Status.Code.RESOURCE_EXHAUSTED, status(8_000).code)
    }

    @Test
    fun acceptsOnlyNormalNamesOfUnknownCalls() = instance().use { instance ->
        for (name in listOf("Later/Call with spaces", "Later/${"a".repeat(300)}")) {
            val method = "$FEDERATION_PACKAGE.$name"
            val answer = rawCall(instance.port, method, signed(method, empty).headers, empty)
            assertEquals(Status.Code.UNIMPLEMENTED, answer.status.code)
            assertNull(answer.trailers.get(FederationMetadata.RESPONSE_SIGNATURE))
        }
    }

    /** The timer fails after the first message. The second message is already on its way. */
    @Test
    fun givesBackTheMemoryAfterAnInternalFailure() {
        val broken = object : FederationClock by FederationClock.System {
            override fun schedule(delay: kotlin.time.Duration, task: () -> Unit) = error("no timer")
        }
        val memory = MemoryBudget(1_000)
        lateinit var transport: ClientCall.Listener<ByteArray>
        val channel = object : io.grpc.Channel() {
            override fun authority() = LOOPBACK

            @Suppress("UNCHECKED_CAST")
            override fun <Request, Response> newCall(
                method: io.grpc.MethodDescriptor<Request, Response>, options: CallOptions,
            ): ClientCall<Request, Response> = object : ClientCall<Request, Response>() {
                override fun start(listener: Listener<Response>, headers: Metadata) {
                    transport = listener as Listener<ByteArray>
                }

                override fun request(count: Int) = Unit
                override fun cancel(message: String?, cause: Throwable?) = Unit
                override fun halfClose() = Unit
                override fun sendMessage(message: Request) = Unit
            }
        }
        val end = startSigned(channel, LIBRARY, empty, memory, broken)
        transport.onMessage(ByteArray(100))
        transport.onMessage(ByteArray(100))
        transport.onClose(Status.CANCELLED, Metadata())
        assertEquals(Status.Code.UNAVAILABLE, end.get(5, TimeUnit.SECONDS).code)
        assertEquals(1_000, memory.free)
    }

    @Test
    fun limitsTheErrorsInTheLog() {
        val clock = TestClock()
        var entries = 0
        val log = LimitedLog(org.slf4j.LoggerFactory.getLogger("test"), clock)
        repeat(100) { log.write { entries++ } }
        assertEquals(10, entries)
        clock.advance(1.minutes)
        log.write { entries++ }
        assertEquals(11, entries)
    }

    /** A flag for compression without the header for it. */
    @Test
    fun rejectsAMessageThatClaimsCompression() = instance().use { instance ->
        val change = { frame: Frame ->
            if (frame.type != Frame.DATA || frame.payload.isEmpty()) listOf(frame)
            else listOf(frame.with(byteArrayOf(1) + frame.payload.drop(1)))
        }
        FrameProxy(instance.port, changeRequest = change).use {
            assertEquals(Status.Code.UNAVAILABLE, signedCall(it.port).code)
        }
    }
}
