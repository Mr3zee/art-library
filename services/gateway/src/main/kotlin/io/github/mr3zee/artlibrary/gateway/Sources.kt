package io.github.mr3zee.artlibrary.gateway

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
import java.util.concurrent.atomic.AtomicBoolean

private val log = LoggerFactory.getLogger("io.github.mr3zee.artlibrary.gateway.Sources")

private val sourceKey = AttributeKey<RequestSource>("RequestSource")

/** The source of the request, for limits only. */
internal val ApplicationCall.source: RequestSource get() = attributes[sourceKey]

/** Finds the source of each call. The rules are in [TrustedProxies.sourceOf]. */
internal fun requestSources(proxies: TrustedProxies) = createApplicationPlugin("RequestSources") {
    val warning = ProxyWarning(proxies)
    onCall { call ->
        val peer = call.peer()
        val forwardedFor = call.request.headers.getAll(HttpHeaders.XForwardedFor).orEmpty()
        call.attributes.put(sourceKey, proxies.sourceOf(peer, forwardedFor))
        if (forwardedFor.isNotEmpty() && peer != null) warning.check(peer)
    }
}

/** `request.local.remoteAddress` isn't safe here: after a reverse DNS lookup, it returns a name that its owner selects. */
private fun ApplicationCall.peer(): InetAddress? =
    ((this as? NettyApplicationCall)?.context?.channel()?.remoteAddress() as? InetSocketAddress)?.address

/** Warns one time when a request seems to come through a proxy that the configuration doesn't have. */
internal class ProxyWarning(private val proxies: TrustedProxies) {
    private val isDone = AtomicBoolean()

    fun check(peer: InetAddress) {
        if (peer in proxies || PRIVATE_NETWORKS.none { peer in it } || !isDone.compareAndSet(false, true)) return
        log.warn(
            "A request from a private address has the header X-Forwarded-For, but GATEWAY_TRUSTED_PROXIES doesn't have this " +
                "address. If it is your reverse proxy, add it. Until then, all users behind it share one limit for sign-in.",
        )
    }

    private companion object {
        val PRIVATE_NETWORKS = listOf(
            "127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "169.254.0.0/16",
            "::1", "fc00::/7", "fe80::/10",
        ).map { checkNotNull(Network.parse(it)) }
    }
}
