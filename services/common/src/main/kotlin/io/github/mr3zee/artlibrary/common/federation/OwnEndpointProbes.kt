package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesRequest
import io.github.mr3zee.artlibrary.federation.v1.InstanceService
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentRequest
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettingsService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.grpc.Metadata
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.security.cert.CertificateException
import java.security.cert.CertificateExpiredException
import java.security.cert.CertificateNotYetValidException
import java.security.cert.X509Certificate
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.client.GrpcClient
import kotlinx.rpc.grpc.statusCode
import kotlinx.rpc.withService
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

/** The two hosts of this instance. The self-test has no other target. */
enum class OwnHost { DOCUMENT, ENDPOINT }

enum class AddressState { PUBLIC, PRIVATE, FORBIDDEN, TOO_MANY, NONE }

enum class HandshakeState { HTTP2, NO_HTTP2, NO_CONNECTION, CERTIFICATE_EXPIRED, CERTIFICATE_NOT_VALID, TLS_FAILED, TIMEOUT }

/** @property source `null` when the call didn't arrive */
class OwnCallResult(val outcome: Outcome, val source: SourceState?) {
    enum class Outcome {
        /** The answer has the signature of this instance. */
        SIGNED,

        /** The port for other instances got the call, and its answer lost the signature. */
        ANSWER_NOT_SIGNED,

        /** The answer is `UNAUTHENTICATED`, for example because the proxy changed a header. */
        REJECTED,

        /** Something else answered. */
        WRONG_SERVICE,
        TIMEOUT,
    }
}

/** `null` in place of a value means that nothing answered. */
enum class PublicState { CLOSED, OPEN }

/**
 * The connections of the self-test. They use the public way, as another instance does, and the rules of the safe client: only checked
 * addresses, time limits, and size limits. No function takes a host, so nobody can use the self-test to look at another system.
 */
class OwnEndpointProbes internal constructor(
    private val domain: FederationDomain,
    private val documentPort: Int,
    private val host: FederationDomain,
    private val port: Int,
    private val resolver: EndpointResolver,
    private val authorities: List<X509Certificate>,
    private val telemetry: OpenTelemetry,
    private val signer: RequestSigner,
    private val ownCalls: OwnCalls,
    private val caa: CaaRecords,
    private val webAppPort: Int = WEB_APP_PORT,
) {
    /**
     * @param domain the own domain from the configuration
     * @param host the host of the own endpoint from the configuration
     * @param resolver from [EndpointResolver.forSelfTest]
     */
    constructor(
        domain: FederationDomain,
        host: FederationDomain,
        port: Int,
        resolver: EndpointResolver,
        authorities: List<X509Certificate>,
        telemetry: OpenTelemetry,
        signer: RequestSigner,
        ownCalls: OwnCalls,
    ) : this(
        domain, HTTPS_PORT, host, port, resolver, authorities, telemetry, signer, ownCalls, DnsCaaRecords(),
    )

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(4))

    val hasSharedSource: Boolean get() = ownCalls.hasSharedSource

    private fun hostOf(target: OwnHost) = if (target == OwnHost.DOCUMENT) domain to documentPort else host to port

    suspend fun address(target: OwnHost): AddressState = try {
        val (host, port) = hostOf(target)
        resolver.resolve(host, port)
        AddressState.PUBLIC
    } catch (e: EndpointException) {
        when (e.problem) {
            EndpointException.Problem.NO_ADDRESS -> AddressState.NONE
            EndpointException.Problem.TOO_MANY_ADDRESSES -> AddressState.TOO_MANY
            else -> if (e.isPrivate) AddressState.PRIVATE else AddressState.FORBIDDEN
        }
    }

    suspend fun document(): DocumentLoad =
        HttpsDocumentLoader(resolver, authorities, documentPort, 5.seconds).use { it.load(domain) }

    suspend fun caa(target: OwnHost): CaaState = caa.find(hostOf(target).first)

    /** Connects with TLS and ends the connection. Tries the addresses in their order until one has a connection. */
    suspend fun handshake(target: OwnHost): HandshakeState = connect(target).first

    /** Returns the address with the connection too, so that the next call uses the same one. */
    private suspend fun connect(target: OwnHost): Pair<HandshakeState, FederationEndpoint?> {
        val (host, port) = hostOf(target)
        val addresses = try {
            resolver.resolve(host, port)
        } catch (_: EndpointException) {
            emptyList()
        }
        for (address in addresses) {
            val state = handshake(address)
            if (state != HandshakeState.NO_CONNECTION) return state to address
        }
        return HandshakeState.NO_CONNECTION to null
    }

    private suspend fun handshake(endpoint: FederationEndpoint): HandshakeState = Socket().use { socket ->
        // A blocked read ignores a cancellation. The end of `use` closes the socket and so ends the read.
        withTimeoutOrNull(HANDSHAKE_TIME) { scope.async { handshake(socket, endpoint) }.await() } ?: HandshakeState.TIMEOUT
    }

    private fun handshake(socket: Socket, endpoint: FederationEndpoint): HandshakeState {
        try {
            socket.connect(InetSocketAddress(endpoint.address, endpoint.port), CONNECT_MILLIS)
        } catch (_: IOException) {
            return HandshakeState.NO_CONNECTION
        }
        val context = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trustManager(authorities)), null) }
        return try {
            val tls = context.socketFactory.createSocket(socket, endpoint.host, endpoint.port, false) as SSLSocket
            tls.sslParameters = tls.sslParameters.apply {
                protocols = arrayOf("TLSv1.3", "TLSv1.2")
                endpointIdentificationAlgorithm = "HTTPS"
                applicationProtocols = arrayOf("h2", "http/1.1")
            }
            tls.startHandshake()
            if (tls.applicationProtocol == "h2") HandshakeState.HTTP2 else HandshakeState.NO_HTTP2
        } catch (e: IOException) {
            val causes = generateSequence<Throwable>(e) { it.cause }.take(10).toList()
            when {
                causes.any { it is CertificateExpiredException || it is CertificateNotYetValidException } -> HandshakeState.CERTIFICATE_EXPIRED
                causes.any { it is CertificateException } -> HandshakeState.CERTIFICATE_NOT_VALID
                else -> HandshakeState.TLS_FAILED
            }
        }
    }

    /** Calls `GetCapabilities` as another instance does. Call it only after a [handshake] with HTTP/2. */
    suspend fun signedCall(): OwnCallResult {
        val endpoint = connect(OwnHost.ENDPOINT).second ?: return OwnCallResult(OwnCallResult.Outcome.WRONG_SERVICE, null)
        val client = FederationClients(telemetry, authorities).create(endpoint)
        var announced: OwnCalls.Announced? = null
        val outcome = try {
            withTimeoutOrNull(CALL_TIME) {
                signer.callOwn({ announced = ownCalls.announce(it) }) {
                    client.withService<InstanceService>().getCapabilities(GetCapabilitiesRequest {})
                }
                OwnCallResult.Outcome.SIGNED
            } ?: OwnCallResult.Outcome.TIMEOUT
        } catch (e: FederationCallException) {
            when {
                // The way works. The log has the failure of the service.
                e.isSigned -> OwnCallResult.Outcome.SIGNED
                announced?.source != null -> OwnCallResult.Outcome.ANSWER_NOT_SIGNED
                e.code == GrpcStatusCode.UNAUTHENTICATED -> OwnCallResult.Outcome.REJECTED
                e.code == GrpcStatusCode.DEADLINE_EXCEEDED -> OwnCallResult.Outcome.TIMEOUT
                else -> OwnCallResult.Outcome.WRONG_SERVICE
            }
        } finally {
            announced?.let(ownCalls::end)
            client.shutdownNow()
        }
        return OwnCallResult(outcome, announced?.source)
    }

    /**
     * Looks for an internal service on the public address. A path rule can open one of them alone, so each one gets a call. The calls read
     * nothing of a user. Each internal service also has a health check, and port 8484 has none.
     */
    suspend fun internalInterface(): PublicState? {
        val endpoint = connect(OwnHost.ENDPOINT).second ?: return null
        val client = FederationClients(telemetry, authorities).create(endpoint)
        try {
            val codes = listOf<suspend (GrpcClient) -> Unit>(
                { it.withService<InstanceSettingsService>().getInstanceDocument(GetInstanceDocumentRequest {}) },
                { it.withService<AccountService>().getInstanceInfo(GetInstanceInfoRequest {}) },
                { it.withService<CatalogService>().getEditions(GetEditionsRequest {}) },
                { it.withService<Health>().check(HealthCheckRequest {}) },
            ).let { calls -> coroutineScope { calls.map { async { unsignedStatus(client, it) } }.awaitAll() } }
            return when {
                // Two of the services can answer with NOT_FOUND too, and nothing on the public address does.
                codes.any { it == GrpcStatusCode.OK || it == GrpcStatusCode.NOT_FOUND } -> PublicState.OPEN
                codes.any { it == null || it == GrpcStatusCode.UNAVAILABLE || it == GrpcStatusCode.DEADLINE_EXCEEDED } -> null
                else -> PublicState.CLOSED
            }
        } finally {
            client.shutdownNow()
        }
    }

    /** Returns the status of a call without a signature, or `null` after the time limit. */
    private suspend fun unsignedStatus(client: GrpcClient, call: suspend (GrpcClient) -> Unit): GrpcStatusCode? =
        withTimeoutOrNull(CALL_TIME / 2) {
            // An internal service signs nothing, so each answer counts.
            val signer = CallSigner { _, _ -> SignedRequest(Metadata()) { _, _ -> true } }
            try {
                withContext(signer.asContextElement()) { call(client) }
                GrpcStatusCode.OK
            } catch (e: GrpcStatusException) {
                e.status.statusCode
            }
        }

    /** Asks for `/api/v1/instance`, which the gateway shows to everyone who reaches the web app. */
    suspend fun webApp(target: OwnHost): PublicState? {
        val (host, port) = hostOf(target)
        return when (val answer = askForWebApp(host, port)) {
            is HttpsDocumentLoader.Answer.Content -> if (isWebApp(answer.bytes)) PublicState.OPEN else PublicState.CLOSED
            is HttpsDocumentLoader.Answer.Problem -> when (answer.problem) {
                DocumentLoad.Problem.STATUS, DocumentLoad.Problem.CONTENT -> PublicState.CLOSED
                // The endpoint can accept only HTTP/2, and then it isn't the web app.
                DocumentLoad.Problem.CONNECTION -> PublicState.CLOSED.takeIf { target == OwnHost.ENDPOINT }
                else -> null
            }
        }
    }

    /**
     * Looks for the web app on the port that `deploy/compose.server.yaml` uses for the private one. A port that doesn't answer is closed for this
     * server, so there is no unknown state.
     */
    suspend fun hasWebAppOnItsPort(): Boolean =
        (askForWebApp(host, webAppPort) as? HttpsDocumentLoader.Answer.Content)?.let { isWebApp(it.bytes) } ?: false

    private suspend fun askForWebApp(host: FederationDomain, port: Int): HttpsDocumentLoader.Answer =
        HttpsDocumentLoader(resolver, authorities, port, 5.seconds).use { it.loadBytes(host, "/api/v1/instance") }

    private fun isWebApp(content: ByteArray): Boolean = try {
        val json = Json.parseToJsonElement(content.decodeToString()) as? JsonObject
        json != null && "registrationMode" in json && "hasAccounts" in json
    } catch (_: SerializationException) {
        false
    }

    private companion object {
        const val WEB_APP_PORT = 8443
        const val CONNECT_MILLIS = 2_000
        val HANDSHAKE_TIME = 5.seconds
        val CALL_TIME = 8.seconds
    }
}
