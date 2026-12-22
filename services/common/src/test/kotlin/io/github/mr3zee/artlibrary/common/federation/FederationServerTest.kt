package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.grpcServer
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesResponse
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.grpc.CallOptions
import io.grpc.Metadata
import io.grpc.Status
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse
import io.grpc.health.v1.HealthListRequest
import io.grpc.health.v1.HealthListResponse
import io.grpc.health.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.flow
import kotlinx.rpc.registerService
import java.io.DataInputStream
import java.net.Socket
import java.nio.ByteBuffer
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes

/** The server for other instances, with a client that sends chosen bytes. */
class FederationServerTest {
    private val empty = ByteArray(0)

    /**
     * A valid request in a form that no serializer makes: the fields in another order, a length in two bytes, and an
     * unknown field.
     */
    private val unusualRequest =
        byteArrayOf(0x12, 0x83.toByte(), 0x00) + "kim".encodeToByteArray() +
            byteArrayOf(0x78, 0x01) + byteArrayOf(0x0A, 0x02, 7, 8)

    private fun assertSigned(answer: RawAnswer, method: String, key: InstancePublicKey = receiverKey.publicKey) {
        val digest = AnswerDigest().apply { answer.messages.forEach(::add) }
        val summary = assertNotNull(digest.finish(answer.status, answer.trailers))
        assertTrue(AnswerBinding(CALLER, RECEIVER, "/$method", NONCE).isSigned(key, summary, answer.trailers))
    }

    private fun assertUnsigned(answer: RawAnswer) = assertNull(answer.trailers.get(FederationMetadata.RESPONSE_SIGNATURE))

    @Test
    fun givesTheExactBytesToTheGuard() = TestInstance().use { instance ->
        val answer = rawCall(instance.port, LIBRARY, signedHeaders("/$LIBRARY", unusualRequest), unusualRequest)
        assertEquals(Status.Code.OK, answer.status.code)
        assertContentEquals(unusualRequest, instance.guard.calls.single().message)
        assertEquals("/$LIBRARY", instance.guard.calls.single().path)
        val handled = assertIs<ReadSharedLibraryRequest>(instance.services.handled.single())
        assertEquals("kim", handled.readerUserName)
        assertEquals(3, answer.messages.size)
        assertSigned(answer, LIBRARY)
    }

    @Test
    fun rejectsBeforeTheHandlerRuns() {
        val trailers = Metadata().apply { put(FederationMetadata.REASON, "INSTANCE_NOT_ALLOWED") }
        val signed = TestGuard()
        for (sign in listOf(false, true)) {
            val guard = TestGuard { call ->
                GuardDecision.Reject(Status.PERMISSION_DENIED, trailers, if (sign) signed.signer(call) else null)
            }
            TestInstance(guard).use { instance ->
                for (method in listOf(CAPABILITIES, LIBRARY)) {
                    val answer = rawCall(instance.port, method, Metadata(), empty)
                    assertEquals(Status.Code.PERMISSION_DENIED, answer.status.code)
                    assertEquals("INSTANCE_NOT_ALLOWED", answer.trailers.get(FederationMetadata.REASON))
                    assertEquals(emptyList(), answer.messages)
                    if (sign) assertSigned(answer, method) else assertUnsigned(answer)
                }
                assertEquals(2, guard.calls.size)
                assertEquals(emptyList(), instance.services.handled)
            }
        }
    }

    @Test
    fun rejectsChangedRequests() = TestInstance().use { instance ->
        val request = unusualRequest
        val valid = { signedHeaders("/$LIBRARY", request) }
        val changed = request.copyOf().also { it[it.lastIndex]++ }
        val twoSignatures = valid().apply { put(FederationMetadata.SIGNATURE, get(FederationMetadata.SIGNATURE)!!) }
        val calls = listOf(
            Triple(LIBRARY, valid(), changed),
            Triple(COVER, valid(), request),
            Triple(LIBRARY, Metadata(), request),
            Triple(LIBRARY, twoSignatures, request),
        )
        for ((method, headers, message) in calls) {
            val answer = rawCall(instance.port, method, headers, message)
            assertEquals(Status.Code.UNAUTHENTICATED, answer.status.code)
            assertUnsigned(answer)
        }
        assertEquals(emptyList(), instance.services.handled)
    }

    @Test
    fun rejectsWrongNumberOfMessages() = TestInstance().use { instance ->
        val none = rawCall(instance.port, LIBRARY, signedHeaders("/$LIBRARY", empty))
        val two = rawCall(instance.port, LIBRARY, signedHeaders("/$LIBRARY", empty), empty, empty)
        for (answer in listOf(none, two)) assertEquals(Status.Code.UNAUTHENTICATED, answer.status.code)
        assertEquals(emptyList(), instance.guard.calls)
        assertEquals(emptyList(), instance.services.handled)
    }

    @Test
    fun signsAnswersToBrokenMessages() = TestInstance().use { instance ->
        val broken = byteArrayOf(0x0A, 0x7F)
        for (method in listOf(CAPABILITIES, LIBRARY)) {
            val answer = rawCall(instance.port, method, signedHeaders("/$method", broken), broken)
            assertEquals(Status.Code.INVALID_ARGUMENT, answer.status.code)
            assertSigned(answer, method)
        }
        assertEquals(emptyList(), instance.services.handled)
    }

    @Test
    fun signsErrorsOfHandlers() {
        val services = TestServices(
            capabilities = { throw IllegalStateException("secret") },
            library = flow {
                emit(TestServices.message(1))
                val trailers = Metadata().apply { put(FederationMetadata.REASON, "NOT_FRIENDS") }
                throw Status.NOT_FOUND.asRuntimeException(trailers)
            },
        )
        TestInstance(services = services).use { instance ->
            val unexpected = rawCall(instance.port, CAPABILITIES, signedHeaders("/$CAPABILITIES", empty), empty)
            assertEquals(Status.Code.INTERNAL, unexpected.status.code)
            assertNull(unexpected.status.description)
            assertSigned(unexpected, CAPABILITIES)

            val expected = rawCall(instance.port, LIBRARY, signedHeaders("/$LIBRARY", empty), empty)
            assertEquals(Status.Code.NOT_FOUND, expected.status.code)
            assertEquals("NOT_FRIENDS", expected.trailers.get(FederationMetadata.REASON))
            assertEquals(1, expected.messages.size)
            assertSigned(expected, LIBRARY)
        }
    }

    @Test
    fun givesTheCallerToTheHandler() {
        val caller = CompletableFuture<VerifiedCaller>()
        val services = TestServices(capabilities = {
            caller.complete(VerifiedCaller.current())
            GetCapabilitiesResponse {}
        })
        TestInstance(services = services).use { instance ->
            rawCall(instance.port, CAPABILITIES, signedHeaders("/$CAPABILITIES", empty), empty)
            assertEquals(VerifiedCaller(CALLER, callerKey.publicKey), caller.get(5, TimeUnit.SECONDS))
        }
    }

    @Test
    fun signsUnimplementedCallsOfTheContract() = TestInstance().use { instance ->
        for (method in listOf("$FEDERATION_PACKAGE.InstanceService/Later", "$FEDERATION_PACKAGE.LaterService/Call")) {
            val answer = rawCall(instance.port, method, signedHeaders("/$method", empty), empty)
            assertEquals(Status.Code.UNIMPLEMENTED, answer.status.code)
            assertSigned(answer, method)
            assertEquals(Status.Code.UNAUTHENTICATED, rawCall(instance.port, method, Metadata(), empty).status.code)
        }
    }

    @Test
    fun servesOnlyTheContract() {
        TestInstance().use { instance ->
            for (method in listOf("grpc.health.v1.Health/Check", "artlibrary.library.v1.AccountService/Register")) {
                val answer = rawCall(instance.port, method, signedHeaders("/$method", empty), empty)
                assertEquals(Status.Code.UNIMPLEMENTED, answer.status.code)
                assertUnsigned(answer)
            }
            assertEquals(emptyList(), instance.guard.calls)
        }
        assertFailsWith<IllegalArgumentException> {
            federationServer(LOOPBACK, 0, OpenTelemetry.noop(), TestGuard()) { registerService<Health> { NoHealth } }
        }
    }

    private object NoHealth : Health {
        override suspend fun check(message: HealthCheckRequest): HealthCheckResponse = awaitCancellation()
        override suspend fun list(message: HealthListRequest): HealthListResponse = awaitCancellation()
        override fun watch(message: HealthCheckRequest): Flow<HealthCheckResponse> = emptyFlow()
    }

    @Test
    fun limitsTheSizeOfRequests() = TestInstance().use { instance ->
        fun call(size: Int): RawAnswer {
            // An unknown field with bytes. Its tag and its length have 4 bytes for these sizes.
            val length = size - 4
            val message = byteArrayOf(0x7A, (length and 0x7F or 0x80).toByte(), (length shr 7 and 0x7F or 0x80).toByte(), (length shr 14).toByte()) +
                ByteArray(length)
            return rawCall(instance.port, CAPABILITIES, signedHeaders("/$CAPABILITIES", message), message)
        }
        assertEquals(Status.Code.OK, call(65_536).status.code)
        assertEquals(1, instance.guard.calls.size)
        val tooLarge = call(65_537)
        assertEquals(Status.Code.RESOURCE_EXHAUSTED, tooLarge.status.code, tooLarge.status.toString())
        assertUnsigned(tooLarge)
        assertEquals(1, instance.guard.calls.size)
        assertEquals(1, instance.services.handled.size)
    }

    /** The clients of grpc-java obey the limit that the server announces. This client doesn't. */
    @Test
    fun limitsTheSizeOfHeaders() = TestInstance().use { instance ->
        fun httpStatus(header: Int): String? = Socket(LOOPBACK, instance.port).use { socket ->
            socket.soTimeout = 5_000
            val fields = listOf(
                ":method" to "POST", ":scheme" to "http", ":path" to "/$CAPABILITIES", ":authority" to RECEIVER,
                "content-type" to "application/grpc", "te" to "trailers", "x" to "a".repeat(header),
            )
            val block = fields.fold(ByteArray(0)) { all, (name, value) ->
                all + byteArrayOf(0) + hpackText(name) + hpackText(value)
            }
            val output = socket.getOutputStream()
            output.write("PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n".encodeToByteArray())
            output.write(frame(type = 4, flags = 0, stream = 0, ByteArray(0)))
            output.write(frame(type = 1, flags = 4, stream = 1, block))
            // The end of the request without a message.
            output.write(frame(type = 0, flags = 1, stream = 1, ByteArray(0)))
            output.flush()
            val input = DataInputStream(socket.getInputStream())
            var status: String? = null
            while (status == null) {
                val length = input.readUnsignedByte() shl 16 or input.readUnsignedShort()
                val type = input.readUnsignedByte()
                input.skipNBytes(5)
                val payload = input.readNBytes(length)
                // The first field is `:status`: an index of the static table, or a name from it with a text.
                if (type == 1) status = if (payload[0] == 0x88.toByte()) "200" else "other"
                if (type == 3 || type == 7) status = "reset"
            }
            status
        }
        assertEquals("200", httpStatus(header = 4_000))
        assertTrue(httpStatus(header = 9_000) != "200")
        assertEquals(emptyList(), instance.guard.calls)
        assertEquals(Status.Code.OK, rawCall(instance.port, CAPABILITIES, signedHeaders("/$CAPABILITIES", empty), empty).status.code)
    }

    private fun frame(type: Int, flags: Int, stream: Int, payload: ByteArray): ByteArray =
        ByteBuffer.allocate(9 + payload.size).put((payload.size shr 16).toByte()).putShort(payload.size.toShort())
            .put(type.toByte()).put(flags.toByte()).putInt(stream).put(payload).array()

    /** A text without the Huffman code: the length with a prefix of 7 bits (RFC 7541, section 5.1), then the bytes. */
    private fun hpackText(text: String): ByteArray {
        val bytes = text.encodeToByteArray()
        if (bytes.size < 127) return byteArrayOf(bytes.size.toByte()) + bytes
        var rest = bytes.size - 127
        var length = byteArrayOf(127)
        while (rest >= 128) {
            length += (rest % 128 + 128).toByte()
            rest /= 128
        }
        return length + rest.toByte() + bytes
    }

    /** The limit of the internal servers stays at 64 MiB in the same process. */
    @Test
    fun keepsTheLimitOfInternalServers() = TestInstance().use {
        val health = object : Health by NoHealth {
            override suspend fun check(message: HealthCheckRequest) = HealthCheckResponse {}
        }
        val server = grpcServer(LOOPBACK, 0, OpenTelemetry.noop()) { services { registerService<Health> { health } } }.start()
        try {
            val unknownField = byteArrayOf(0x7A, 0x80.toByte(), 0x80.toByte(), 0x40) + ByteArray(1024 * 1024)
            val answer = rawCall(server.port, "grpc.health.v1.Health/Check", Metadata(), unknownField)
            assertEquals(Status.Code.OK, answer.status.code, answer.status.toString())
        } finally {
            server.shutdownNow()
        }
    }

    @Test
    fun rejectsCompressedRequests() = TestInstance().use { instance ->
        val options = CallOptions.DEFAULT.withCompression("gzip")
        val message = ByteArray(0)
        val answer = rawCall(instance.port, CAPABILITIES, signedHeaders("/$CAPABILITIES", message), message, options = options)
        assertEquals(Status.Code.UNIMPLEMENTED, answer.status.code)
        assertEquals(emptyList(), instance.guard.calls)
        assertEquals(emptyList(), instance.services.handled)
    }

    @Test
    fun compressesOnlyLibraries() = TestInstance().use { instance ->
        val encoding = Metadata.Key.of("grpc-encoding", Metadata.ASCII_STRING_MARSHALLER)
        val encodings = listOf(LIBRARY, CAPABILITIES).map { method ->
            val answer = rawCall(instance.port, method, signedHeaders("/$method", empty), empty)
            assertSigned(answer, method)
            answer.headers?.get(encoding)
        }
        assertEquals(listOf("gzip", "identity"), encodings)
    }

    @Test
    fun endsCallsAtTheTimeLimitOfTheServer() {
        val canceled = CompletableFuture<Unit>()
        val services = TestServices(library = flow {
            emit(TestServices.message(1))
            try {
                awaitCancellation()
            } finally {
                canceled.complete(Unit)
            }
        })
        val limits = { method: String -> FederationLimits.of(method).copy(time = 400.milliseconds) }
        TestInstance(services = services, limits = limits).use { instance ->
            val slowHandler = rawCall(instance.port, LIBRARY, signedHeaders("/$LIBRARY", empty), empty)
            assertEquals(Status.Code.DEADLINE_EXCEEDED, slowHandler.status.code)
            assertEquals(1, slowHandler.messages.size)
            assertSigned(slowHandler, LIBRARY)
            canceled.get(5, TimeUnit.SECONDS)

            val slowCaller =
                rawCall(instance.port, LIBRARY, signedHeaders("/$LIBRARY", empty), empty, halfClose = false)
            assertEquals(Status.Code.DEADLINE_EXCEEDED, slowCaller.status.code)
            assertEquals(1, instance.guard.calls.size)
        }
    }

    @Test
    fun givesACancellationToTheHandler() {
        val canceled = CompletableFuture<Unit>()
        val services = TestServices(library = flow {
            try {
                emit(TestServices.message(1))
                awaitCancellation()
            } finally {
                canceled.complete(Unit)
            }
        })
        TestInstance(services = services).use { instance ->
            withPlainChannel(instance.port) { channel ->
                val call = channel.newCall(bytesMethod(LIBRARY), CallOptions.DEFAULT)
                val listener = RawListener()
                call.start(listener, signedHeaders("/$LIBRARY", empty))
                call.request(2)
                call.sendMessage(empty)
                call.halfClose()
                await { listener.messages.size == 1 }
                assertTrue(!canceled.isDone)
                call.cancel("The visitor left", null)
                canceled.get(5, TimeUnit.SECONDS)
            }
        }
    }

    @Test
    fun stopsTheHandlerForASlowReader() {
        val sent = AtomicInteger()
        val total = 256
        val services = TestServices(library = flow {
            repeat(total) {
                emit(TestServices.message(it, padding = 512 * 1024))
                sent.incrementAndGet()
            }
        })
        // Without compression, because the text compresses to almost nothing.
        val limits = { method: String -> FederationLimits.of(method).copy(time = 1.minutes, compressed = false) }
        TestInstance(services = services, limits = limits).use { instance ->
            withPlainChannel(instance.port) { channel ->
                val call = channel.newCall(bytesMethod(LIBRARY), CallOptions.DEFAULT)
                val listener = RawListener()
                call.start(listener, signedHeaders("/$LIBRARY", empty))
                call.request(1)
                call.sendMessage(empty)
                call.halfClose()
                await { listener.messages.size == 1 }
                var before = -1
                while (before != sent.get()) {
                    before = sent.get()
                    Thread.sleep(500)
                }
                // The windows of the connection have at most 8 MiB, and the server holds one more message.
                assertTrue(before <= 18, "The handler sent $before messages to a reader that waits.")
                call.request(Int.MAX_VALUE)
                val answer = listener.answer.get(30, TimeUnit.SECONDS)
                assertEquals(total, answer.messages.size)
                assertSigned(answer, LIBRARY)
            }
        }
    }

    @Test
    fun limitsTheCallsOfAConnection() {
        val running = AtomicInteger()
        val services = TestServices(library = flow {
            running.incrementAndGet()
            awaitCancellation()
        })
        TestInstance(services = services).use { instance ->
            withPlainChannel(instance.port) { channel ->
                repeat(40) {
                    val call = channel.newCall(bytesMethod(LIBRARY), CallOptions.DEFAULT)
                    call.start(RawListener(), signedHeaders("/$LIBRARY", empty))
                    call.sendMessage(empty)
                    call.halfClose()
                }
                await { running.get() >= 32 }
                Thread.sleep(300)
                assertEquals(32, running.get())
            }
        }
    }

    private fun await(condition: () -> Boolean) {
        val end = System.nanoTime() + TimeUnit.SECONDS.toNanos(10)
        while (!condition()) {
            check(System.nanoTime() < end) { "The condition didn't become true." }
            Thread.sleep(10)
        }
    }
}
