package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Metadata
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.SocketAddress
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.abs

/** What the port for other instances sees as the source of the own call. The port has no TLS, so the other end is always a proxy. */
enum class SourceState {
    /** The proxy is trusted, and it names its client. */
    CLIENT,

    /** `FEDERATION_TRUSTED_PROXIES` doesn't have the other end of the connection. */
    PROXY_NOT_TRUSTED,

    /** The proxy is trusted, but `X-Forwarded-For` has no valid address of a client. */
    CLIENT_NOT_NAMED,

    /** `FEDERATION_SOURCE_LIMITS=off`: no limit uses the source. */
    NOT_USED,
}

/**
 * The only way for a request with the own domain. [RequestVerifier] rejects each such request, and this class doesn't change it.
 *
 * The self-test announces the random nonce of its next call, and the server accepts one request with this nonce, for `GetCapabilities`
 * only, with the signature of the current own key. Without a self-test, nothing is announced, and each request goes to the normal checks.
 */
class OwnCalls {
    /** [nonce] is in the headers of the call, so only the proxy of this instance can see it. */
    internal class Announced(val nonce: String) {
        /** `null` until the call arrives. */
        @Volatile
        var source: SourceState? = null
            internal set
    }

    private val announced = AtomicReference<Announced?>()

    /** All calls of several other instances had one source address, see [SharedSourceWarning]. */
    @Volatile
    var hasSharedSource = false
        internal set

    internal fun announce(nonce: String): Announced = Announced(nonce).also(announced::set)

    /** The call ended. A later copy of the request gets the normal answer. */
    internal fun end(call: Announced) {
        announced.compareAndSet(call, null)
    }

    /** Only the nonce is checked, because the message isn't there yet. After [accept], no other request has this nonce. */
    internal fun isAnnounced(headers: Metadata): Boolean {
        val expected = announced.get() ?: return false
        return RequestSignature.parse(headers)?.let { hasNonce(it, expected) } == true
    }

    private fun hasNonce(signature: RequestSignature, expected: Announced) =
        MessageDigest.isEqual(signature.parameters.nonce.encodeToByteArray(), expected.nonce.encodeToByteArray())

    /** Returns `null` for each request that isn't the announced one. The normal checks then decide. */
    internal fun accept(
        call: IncomingCall,
        ownDomain: FederationDomain,
        ownKey: SigningKey,
        clock: FederationClock,
        source: () -> SourceState,
    ): AnswerBinding? {
        val expected = announced.get() ?: return null
        if (call.path != PATH) return null
        val signature = RequestSignature.parse(call.headers) ?: return null
        val parameters = signature.parameters
        val isExpected = hasNonce(signature, expected) &&
            parameters.domain == ownDomain && signature.destination == ownDomain.toString() &&
            parameters.keyId == ownKey.publicKey.id &&
            abs(clock.now().epochSecond - parameters.created) <= RequestVerifier.MAX_CLOCK_SKEW.inWholeSeconds
        if (!isExpected || !signature.isSignedBy(ownKey.publicKey, call.path, call.message)) return null
        // One request only.
        if (!announced.compareAndSet(expected, null)) return null
        expected.source = source()
        return AnswerBinding(ownDomain, ownDomain, call.path, parameters.nonce)
    }

    internal companion object {
        const val PATH = "/$FEDERATION_PACKAGE.InstanceService/GetCapabilities"
    }
}

/** Compares the other end of the connection and the source after the headers with [trustedProxies]. */
internal fun sourceState(trustedProxies: List<Network>, headers: Metadata, connection: SocketAddress?): SourceState {
    fun isTrusted(address: InetAddress) = trustedProxies.any { address in it }
    val peer = (connection as? InetSocketAddress)?.address
    if (peer == null || !isTrusted(peer)) return SourceState.PROXY_NOT_TRUSTED
    val forwarded = headers.getAll(SourceAddresses.FORWARDED_FOR)?.flatMap { it.split(',') }.orEmpty()
    // The same rule as in `SourceAddresses`: the first address from the end that isn't a trusted proxy.
    for (text in forwarded.asReversed()) {
        val address = parseAddress(text.trim()) ?: return SourceState.CLIENT_NOT_NAMED
        if (!isTrusted(address)) return SourceState.CLIENT
    }
    return SourceState.CLIENT_NOT_NAMED
}
