package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesRequest
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesResponse
import io.github.mr3zee.artlibrary.federation.v1.InstanceService
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverResponse
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedPageStart
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryService
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.grpc.CallOptions
import io.grpc.ClientCall
import io.grpc.Grpc
import io.grpc.HandlerRegistry
import io.grpc.ManagedChannel
import io.grpc.Metadata
import io.grpc.MethodDescriptor
import io.grpc.Server
import io.grpc.ServerCall
import io.grpc.ServerMethodDefinition
import io.grpc.Status
import io.grpc.TlsServerCredentials
import io.grpc.netty.shaded.io.grpc.netty.NettyChannelBuilder
import io.grpc.netty.shaded.io.grpc.netty.NettyServerBuilder
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.client.GrpcClient
import kotlinx.rpc.grpc.server.GrpcServer
import kotlinx.rpc.grpc.status
import kotlinx.rpc.registerService
import java.net.InetAddress
import java.net.InetSocketAddress
import java.nio.file.Files
import java.security.KeyStore
import java.security.cert.X509Certificate
import java.util.Collections
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import javax.net.ssl.ExtendedSSLSession
import javax.net.ssl.KeyManager
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SNIHostName
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs

internal fun domain(text: String): FederationDomain = checkNotNull(FederationDomain.parse(text)) { text }

val CALLER = domain("a.example")
val RECEIVER = domain("b.example")

/** RFC 6761: this name never resolves. */
const val ENDPOINT_HOST = "books.b.invalid"
const val NONCE = "AAECAwQFBgcICQoLDA0ODw=="

const val CAPABILITIES = "$FEDERATION_PACKAGE.InstanceService/GetCapabilities"
const val LIBRARY = "$FEDERATION_PACKAGE.SharedLibraryService/ReadSharedLibrary"
const val COVER = "$FEDERATION_PACKAGE.SharedLibraryService/ReadSharedCover"

internal val callerKey = InstanceKey.generate()
internal val receiverKey = InstanceKey.generate()

/** The smallest signer, with a fixed time and nonce. */
internal class TestSigner(private val expectedKey: InstancePublicKey = receiverKey.publicKey) : CallSigner {
    val signed: MutableList<ByteArray> = Collections.synchronizedList(mutableListOf())

    override fun sign(path: String, message: ByteArray): SignedRequest {
        signed += message
        val binding = AnswerBinding(CALLER, RECEIVER, path, NONCE)
        return SignedRequest(signedHeaders(path, message)) { answer, trailers ->
            binding.isSigned(expectedKey, answer, trailers)
        }
    }
}

internal fun signedHeaders(path: String, message: ByteArray): Metadata = RequestSignature.create(
    callerKey, path, message, RECEIVER, SignatureParameters(1782212400, NONCE, CALLER, callerKey.publicKey.id),
).toMetadata()

/** The smallest verifier, for tests of the transport. */
internal class TestGuard(private val decide: (IncomingCall) -> GuardDecision? = { null }) : CallGuard {
    val calls: MutableList<IncomingCall> = Collections.synchronizedList(mutableListOf())

    override fun check(call: IncomingCall): GuardDecision {
        calls += call
        decide(call)?.let { return it }
        val signature = RequestSignature.parse(call.headers) ?: return GuardDecision.Reject(Status.UNAUTHENTICATED)
        val isValid = signature.destination == RECEIVER.toString() &&
            signature.isSignedBy(callerKey.publicKey, call.path, call.message)
        if (!isValid) return GuardDecision.Reject(Status.UNAUTHENTICATED)
        return GuardDecision.Accept(VerifiedCaller(CALLER, callerKey.publicKey), sign = signer(call))
    }

    fun signer(call: IncomingCall): (AnswerSummary) -> Metadata {
        val binding = AnswerBinding(CALLER, RECEIVER, call.path, NONCE)
        return { binding.sign(receiverKey, it) }
    }
}

/** The services of the receiver. It records each handler that runs. */
internal class TestServices(
    private val capabilities: suspend () -> GetCapabilitiesResponse = { GetCapabilitiesResponse { features = listOf("x") } },
    private val library: Flow<ReadSharedLibraryResponse> = flow { repeat(3) { emit(message(it)) } },
    private val cover: Flow<ReadSharedCoverResponse> = flow {},
) {
    val handled: MutableList<Any> = Collections.synchronizedList(mutableListOf())

    val instance = object : InstanceService {
        override suspend fun getCapabilities(message: GetCapabilitiesRequest): GetCapabilitiesResponse {
            handled += message
            return capabilities()
        }
    }

    val shared = object : SharedLibraryService {
        override fun readSharedLibrary(message: ReadSharedLibraryRequest): Flow<ReadSharedLibraryResponse> {
            handled += message
            return library
        }

        override fun readSharedCover(message: ReadSharedCoverRequest): Flow<ReadSharedCoverResponse> {
            handled += message
            return cover
        }
    }

    companion object {
        fun message(index: Int, padding: Int = 0) = ReadSharedLibraryResponse {
            part = ReadSharedLibraryResponse.Part.Start(
                SharedPageStart {
                    firstItem = index
                    library = SharedLibraryHeader { ownerDisplayName = "a".repeat(padding) }
                },
            )
        }
    }
}

internal class TestInstance(
    val guard: TestGuard = TestGuard(),
    val services: TestServices = TestServices(),
    limits: (String) -> CallLimits = FederationLimits::of,
    callGuard: CallGuard = guard,
    authorization: CallAuthorization = CallAuthorization { _, _ -> },
    unchecked: UncheckedLimits = FederationLimits.UNCHECKED,
    clock: FederationClock = FederationClock.System,
    telemetry: OpenTelemetry = OpenTelemetry.noop(),
    connection: ConnectionLimits = FederationLimits.CONNECTION,
) : AutoCloseable {
    private val server: GrpcServer = federationServer(
        LOOPBACK, 0, telemetry, callGuard, authorization, limits, unchecked, clock, connection,
    ) {
        registerService<InstanceService> { services.instance }
        registerService<SharedLibraryService> { services.shared }
    }.start()
    val port: Int get() = server.port

    override fun close() {
        server.shutdownNow()
    }
}

/** A message of an answer, or its end. */
internal class RawAnswer(val headers: Metadata?, val messages: List<ByteArray>, val status: Status, val trailers: Metadata)

internal fun bytesMethod(name: String): MethodDescriptor<ByteArray, ByteArray> =
    MethodDescriptor.newBuilder(ByteArrayMarshaller, ByteArrayMarshaller)
        .setType(MethodDescriptor.MethodType.BIDI_STREAMING).setFullMethodName(name).build()

internal class RawListener : ClientCall.Listener<ByteArray>() {
    @Volatile
    private var headers: Metadata? = null
    val messages: MutableList<ByteArray> = Collections.synchronizedList(mutableListOf())
    val answer = CompletableFuture<RawAnswer>()

    override fun onHeaders(headers: Metadata) {
        this.headers = headers
    }

    override fun onMessage(message: ByteArray) {
        messages += message
    }

    override fun onClose(status: Status, trailers: Metadata) {
        answer.complete(RawAnswer(headers, messages.toList(), status, trailers))
    }
}

internal fun <T> withPlainChannel(port: Int, block: (ManagedChannel) -> T): T {
    val channel = NettyChannelBuilder.forAddress(LOOPBACK, port).usePlaintext().maxInboundMessageSize(Int.MAX_VALUE).build()
    try {
        return block(channel)
    } finally {
        channel.shutdownNow()
    }
}

/** Sends bytes without any code of the project, as a program that another person wrote. */
internal fun rawCall(
    port: Int,
    method: String,
    headers: Metadata,
    vararg messages: ByteArray,
    options: CallOptions = CallOptions.DEFAULT,
    halfClose: Boolean = true,
): RawAnswer = withPlainChannel(port) { channel ->
    val call = channel.newCall(bytesMethod(method), options)
    val listener = RawListener()
    call.start(listener, headers)
    call.request(Int.MAX_VALUE)
    messages.forEach(call::sendMessage)
    if (halfClose) call.halfClose()
    listener.answer.get(20, TimeUnit.SECONDS)
}

/** A certificate for [host] that no authority signed. */
internal class TestCertificate(host: String) {
    val keyManagers: Array<KeyManager>
    val certificate: X509Certificate

    init {
        val directory = Files.createTempDirectory("federation-test")
        val file = directory.resolve("key.p12")
        val command = listOf(
            "${System.getProperty("java.home")}/bin/keytool", "-genkeypair", "-alias", "test", "-keyalg", "EC",
            "-groupname", "secp256r1", "-dname", "CN=test", "-ext", "san=dns:$host", "-validity", "2",
            "-storetype", "PKCS12", "-storepass", PASSWORD, "-keystore", file.toString(),
        )
        val process = ProcessBuilder(command).redirectErrorStream(true).start()
        val output = process.inputStream.bufferedReader().readText()
        check(process.waitFor() == 0) { output }
        val store = KeyStore.getInstance("PKCS12")
        Files.newInputStream(file).use { store.load(it, PASSWORD.toCharArray()) }
        Files.delete(file)
        Files.delete(directory)
        certificate = store.getCertificate("test") as X509Certificate
        keyManagers = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
            .apply { init(store, PASSWORD.toCharArray()) }.keyManagers
    }

    private companion object {
        const val PASSWORD = "password"
    }
}

internal val endpointCertificate by lazy { TestCertificate(ENDPOINT_HOST) }

/** An answer that [TlsProxy] sends. With `null` in place of it, the proxy breaks the connection in the stream. */
internal class ProxiedAnswer(val messages: List<ByteArray>, val status: Status, val trailers: Metadata)

/** A reverse proxy that ends TLS, forwards the bytes to [backend], and can change the answer. */
internal class TlsProxy(
    backend: Int,
    certificate: TestCertificate = endpointCertificate,
    private val change: (ProxiedAnswer) -> ProxiedAnswer? = { it },
) : AutoCloseable {
    val authorities: MutableList<String?> = Collections.synchronizedList(mutableListOf())

    /** The names from SNI. */
    val serverNames: MutableList<String> = Collections.synchronizedList(mutableListOf())
    private val channel = NettyChannelBuilder.forAddress(LOOPBACK, backend).usePlaintext().proxyDetector { null }
        .maxInboundMessageSize(Int.MAX_VALUE).build()
    private val server: Server = NettyServerBuilder.forAddress(
        InetSocketAddress(LOOPBACK, 0),
        TlsServerCredentials.newBuilder().keyManager(*certificate.keyManagers).build(),
    ).fallbackHandlerRegistry(Forward()).maxInboundMessageSize(Int.MAX_VALUE).build().start()
    val port: Int get() = server.port

    override fun close() {
        server.shutdownNow()
        channel.shutdownNow()
    }

    private inner class Forward : HandlerRegistry() {
        override fun lookupMethod(methodName: String, authority: String?): ServerMethodDefinition<*, *> {
            authorities += authority
            return ServerMethodDefinition.create(bytesMethod(methodName)) { call, headers ->
                // The session forgets the names when the connection ends.
                val session = call.attributes.get(Grpc.TRANSPORT_ATTR_SSL_SESSION) as ExtendedSSLSession
                serverNames += session.requestedServerNames.map { (it as SNIHostName).asciiName }
                val upstream = channel.newCall(call.methodDescriptor, CallOptions.DEFAULT)
                val listener = RawListener()
                listener.answer.thenAccept { finish(call, it) }
                upstream.start(listener, headers)
                upstream.request(Int.MAX_VALUE)
                call.request(Int.MAX_VALUE)
                object : ServerCall.Listener<ByteArray>() {
                    override fun onMessage(message: ByteArray) = upstream.sendMessage(message)
                    override fun onHalfClose() = upstream.halfClose()
                    override fun onCancel() = upstream.cancel("The caller canceled", null)
                }
            }
        }

        private fun finish(call: ServerCall<ByteArray, ByteArray>, answer: RawAnswer) {
            val changed = change(ProxiedAnswer(answer.messages, answer.status, answer.trailers))
            if (changed == null) {
                call.sendHeaders(Metadata())
                answer.messages.dropLast(1).forEach(call::sendMessage)
                Thread.sleep(100)
                server.shutdownNow()
                return
            }
            if (changed.messages.isNotEmpty()) call.sendHeaders(Metadata())
            changed.messages.forEach(call::sendMessage)
            call.close(changed.status, changed.trailers)
        }
    }
}

internal fun testClient(
    port: Int,
    root: X509Certificate? = endpointCertificate.certificate,
    telemetry: OpenTelemetry = OpenTelemetry.noop(),
    memory: MemoryBudget = MemoryBudget(256L * 1024 * 1024),
    clock: FederationClock = FederationClock.System,
    limits: (String) -> CallLimits = FederationLimits::of,
): GrpcClient = FederationClients(telemetry, listOfNotNull(root), limits, memory, clock).create(testEndpoint(port))

internal fun testEndpoint(port: Int) =
    FederationEndpoint(ENDPOINT_HOST, InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1)), port)

internal fun <T> withClient(client: GrpcClient, signer: CallSigner = TestSigner(), block: suspend (GrpcClient) -> T): T =
    try {
        runBlocking { withContext(signer.asContextElement()) { block(client) } }
    } finally {
        client.shutdownNow()
    }

internal suspend fun failure(block: suspend () -> Unit): GrpcStatusException = assertFailsWith<GrpcStatusException> { block() }

/** The status that arrived in an answer without a valid signature. */
internal suspend fun unverified(block: suspend () -> Unit): UnverifiedAnswerException {
    val status = failure(block).status
    assertEquals(Status.Code.UNAVAILABLE, status.code)
    return assertIs<UnverifiedAnswerException>(status.cause)
}
