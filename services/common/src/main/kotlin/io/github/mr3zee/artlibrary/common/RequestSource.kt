package io.github.mr3zee.artlibrary.common

import io.github.mr3zee.artlibrary.common.federation.Network
import io.github.mr3zee.artlibrary.common.federation.parseAddress
import java.net.Inet4Address
import java.net.InetAddress

/**
 * Where a request comes from, for limits only. It is personal data, so it must not reach a log, a trace, or a metric.
 *
 * @property address the IPv4 address, or the IPv6 network with 64 bits, which is one home or one server
 * @property site the IPv4 address, or the IPv6 network with 48 bits. One customer often gets all 65,536 networks in it.
 */
data class RequestSource(val address: String, val site: String) {
    override fun toString() = "RequestSource"

    companion object {
        /** All requests without a known source share it, so they share one limit. */
        val UNKNOWN = RequestSource("unknown", "unknown")

        fun of(address: InetAddress): RequestSource {
            if (address is Inet4Address) return RequestSource(address.hostAddress, address.hostAddress)
            fun network(bytes: Int) = InetAddress.getByAddress(address.address.copyOf(bytes).copyOf(16)).hostAddress
            return RequestSource("${network(8)}/64", "${network(6)}/48")
        }
    }
}

/** The reverse proxies whose `X-Forwarded-For` counts. */
class TrustedProxies(private val networks: List<Network>) {
    operator fun contains(address: InetAddress): Boolean = networks.any { address in it }

    /**
     * Finds the source of a request.
     *
     * Each proxy adds the address of its client at the end of the header, and a stranger can write only the first ones. So
     * this function reads from the end, and stops at the first address that isn't a trusted proxy. It also stops at a text
     * that isn't an address: the source is then the proxy that sent the text.
     *
     * @param peer the other end of the connection
     * @param forwardedFor the values of all `X-Forwarded-For` headers, in their order
     */
    fun sourceOf(peer: InetAddress?, forwardedFor: List<String>): RequestSource {
        var source = peer ?: return RequestSource.UNKNOWN
        for (text in forwardedFor.flatMap { it.split(',') }.asReversed()) {
            if (source !in this) break
            source = parseAddress(text.trim()) ?: break
        }
        return RequestSource.of(source)
    }

    companion object {
        val NONE = TrustedProxies(emptyList())

        /**
         * Reads a list of addresses and networks with commas between them from the variable [name].
         *
         * @throws StartupException when an entry isn't valid, or when it trusts all addresses
         */
        fun fromEnvironment(name: String, environment: Environment): TrustedProxies {
            val entries = environment.optional(name)?.split(',')?.map { it.trim() } ?: return NONE
            return TrustedProxies(
                entries.map { entry ->
                    Network.parse(entry)?.takeUnless { entry.substringAfter('/', "").toIntOrNull() == 0 }
                        ?: throw StartupException(
                            "$name must be a list of addresses and networks such as 127.0.0.1,172.18.0.0/16, " +
                                "but it has \"$entry\".",
                        )
                },
            )
        }
    }
}
