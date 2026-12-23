package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.federation.ProxyState
import io.github.mr3zee.artlibrary.common.RequestSource
import io.github.mr3zee.artlibrary.common.TrustedProxies
import io.github.mr3zee.artlibrary.common.federation.Network
import io.ktor.http.HttpHeaders
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.createApplicationPlugin
import io.ktor.server.netty.NettyApplicationCall
import io.ktor.util.AttributeKey
import org.slf4j.LoggerFactory
import java.net.InetAddress
import java.net.InetSocketAddress
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.TimeMark
import kotlin.time.TimeSource

private val log = LoggerFactory.getLogger("io.github.mr3zee.artlibrary.gateway.Sources")

private class CallSource(val result: TrustedProxies.Result, val check: ProxyCheck, val limits: PublicRequestLimits)

private val sourceKey = AttributeKey<CallSource>("RequestSource")

/** The source of the request, for limits only. */
internal val ApplicationCall.source: RequestSource get() = attributes[sourceKey].result.source

/** The source of a request that has a password, for limits only. Reports a proxy that doesn't name its clients. */
internal fun ApplicationCall.passwordSource(): RequestSource {
    val source = attributes[sourceKey]
    if (!source.result.isComplete) source.check.reportMissingClient()
    return source.result.source
}

/** What [ProxyCheck] saw in the last hour, for the administrator. */
internal val ApplicationCall.proxyState: ProxyState get() = attributes[sourceKey].check.state

/** Counts a request that needs no session. Each route without a session calls it first, except the health routes. */
internal fun ApplicationCall.limitPublicRequest() {
    val source = attributes[sourceKey]
    if (!source.limits.tryAcquire(source.result.source)) throw tooManyRequests()
}

/** [limitPublicRequest] for the sign-out. A stranger at the same address must not stop a user from ending the session [token]. */
internal fun ApplicationCall.limitSignOut(token: String?) {
    if (token == null || !attributes[sourceKey].limits.isRemembered(token)) limitPublicRequest()
}

internal fun ApplicationCall.rememberSession(token: String) = attributes[sourceKey].limits.remember(token)

internal fun ApplicationCall.forgetSession(token: String) = attributes[sourceKey].limits.forget(token)

/** Runs [resolve] for the session [token]. Counts an unknown token, because each one costs a transaction. */
internal suspend fun <T> ApplicationCall.limitUnknownSession(token: String, resolve: suspend () -> T): T {
    val source = attributes[sourceKey]
    return source.limits.limitUnknownSession(source.result.source, token, resolve)
}

/** Finds the source of each call. The rules are in [TrustedProxies.find]. */
internal fun requestSources(proxies: TrustedProxies, limits: PublicRequestLimits) = createApplicationPlugin("RequestSources") {
    val check = ProxyCheck(proxies)
    onCall { call ->
        val peer = call.peer()
        val forwardedFor = call.request.headers.getAll(HttpHeaders.XForwardedFor).orEmpty()
        call.attributes.put(sourceKey, CallSource(proxies.find(peer, forwardedFor), check, limits))
        if (forwardedFor.isNotEmpty() && peer != null) check.reportUnknownProxy(peer)
    }
}

/** `request.local.remoteAddress` isn't safe here: after a reverse DNS lookup, it returns a name that its owner selects. */
private fun ApplicationCall.peer(): InetAddress? =
    ((this as? NettyApplicationCall)?.context?.channel()?.remoteAddress() as? InetSocketAddress)?.address

/**
 * Reports a wrong configuration of the proxy, because then one stranger can block the sign-in of all users. While requests show the
 * problem, the error comes again every 10 minutes.
 */
internal class ProxyCheck(private val proxies: TrustedProxies, time: TimeSource = TimeSource.Monotonic) {
    private val unknownProxy = Reminder(time)
    private val missingClient = Reminder(time)

    /**
     * A problem ends one hour after its last request. A client in the own network can send the header without a proxy, so one wrong
     * request must not show a problem forever.
     */
    val state: ProxyState
        get() = when {
            unknownProxy.isRecent -> ProxyState.NOT_TRUSTED
            missingClient.isRecent -> ProxyState.CLIENT_NOT_NAMED
            else -> ProxyState.NO_PROBLEM
        }

    /** Call it for a request with `X-Forwarded-For`. */
    fun reportUnknownProxy(peer: InetAddress) {
        if (peer in proxies || PRIVATE_NETWORKS.none { peer in it } || !unknownProxy.isDue()) return
        log.error(
            "Unknown proxy? A request from a private address has the header X-Forwarded-For, but GATEWAY_TRUSTED_PROXIES doesn't have this " +
                "address. If it is your reverse proxy, add it. Until then, all users behind it share one limit, and one stranger " +
                "can block the sign-in of all of them.",
        )
    }

    fun reportMissingClient() {
        if (!missingClient.isDue()) return
        log.error(
            "Proxy without the address of its client: a proxy in GATEWAY_TRUSTED_PROXIES sent a request with a password, but no valid address of its client in " +
                "X-Forwarded-For. Set this header in the proxy, with an address and without a port. Until then, all users behind " +
                "it share one limit, and one stranger can block the sign-in of all of them.",
        )
    }

    private class Reminder(private val time: TimeSource) {
        private var last: TimeMark? = null

        /** The last problem, also when it was too early for one more log line. */
        private var seen: TimeMark? = null

        @get:Synchronized
        val isRecent: Boolean get() = seen?.let { it.elapsedNow() < 1.hours } == true

        @Synchronized
        fun isDue(): Boolean {
            seen = time.markNow()
            if (last?.let { it.elapsedNow() < 10.minutes } == true) return false
            last = time.markNow()
            return true
        }
    }

    private companion object {
        val PRIVATE_NETWORKS = listOf(
            "127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "169.254.0.0/16",
            "::1", "fc00::/7", "fe80::/10",
        ).map { checkNotNull(Network.parse(it)) }
    }
}
