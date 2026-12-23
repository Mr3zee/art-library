package io.github.mr3zee.artlibrary.common

import io.github.mr3zee.artlibrary.common.federation.Network
import io.github.mr3zee.artlibrary.common.federation.parseAddress
import java.net.Inet4Address
import java.net.InetAddress

/** The addresses that a NAT64 gateway makes from IPv4 addresses. Without this rule, all of them are one IPv6 network. */
private val NAT64 = checkNotNull(Network.parse("64:ff9b::/96"))

/** The shortest prefixes of a trusted network. A shorter one is most likely a mistake, and several can cover everything. */
private const val MIN_IPV4_PREFIX = 8
private const val MIN_IPV6_PREFIX = 16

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
            if (address in NAT64) return of(InetAddress.getByAddress(address.address.copyOfRange(12, 16)))
            if (address is Inet4Address) return RequestSource(address.hostAddress, address.hostAddress)
            fun network(bytes: Int) = InetAddress.getByAddress(address.address.copyOf(bytes).copyOf(16)).hostAddress
            return RequestSource("${network(8)}/64", "${network(6)}/48")
        }
    }
}

/** The reverse proxies whose `X-Forwarded-For` counts. */
class TrustedProxies(private val networks: List<Network>) {
    /** @property isComplete `false` when a trusted proxy sent no address of its client, so [source] is this proxy */
    class Result(val source: RequestSource, val isComplete: Boolean)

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
    fun find(peer: InetAddress?, forwardedFor: List<String>): Result {
        var source = peer ?: return Result(RequestSource.UNKNOWN, isComplete = true)
        var isComplete = source !in this || forwardedFor.isNotEmpty()
        for (text in forwardedFor.flatMap { it.split(',') }.asReversed()) {
            if (source !in this) break
            val next = parseAddress(text.trim())
            if (next == null) {
                isComplete = false
                break
            }
            source = next
        }
        return Result(RequestSource.of(source), isComplete)
    }

    companion object {
        val NONE = TrustedProxies(emptyList())

        /**
         * Reads a list of addresses and networks with commas between them from the variable [name].
         *
         * @throws StartupException when an entry isn't valid, or when its network is too large
         */
        fun fromEnvironment(name: String, environment: Environment): TrustedProxies =
            networksFromEnvironment(name, environment).ifEmpty { return NONE }.let(::TrustedProxies)

        /** The same rules for a service that uses the networks itself. */
        fun networksFromEnvironment(name: String, environment: Environment): List<Network> =
            environment.optional(name)?.split(',')?.map { it.trim() }.orEmpty().map { entry ->
                val network = Network.parse(entry) ?: throw StartupException(
                    "$name must be a list of addresses and networks such as 127.0.0.1,172.18.0.0/16, " +
                        "but it has \"$entry\".",
                )
                val minimum = if (':' in entry) MIN_IPV6_PREFIX else MIN_IPV4_PREFIX
                if ('/' in entry && entry.substringAfter('/').toInt() < minimum) {
                    throw StartupException("$name has the network \"$entry\", which is too large. Use /$minimum or a longer prefix.")
                }
                network
            }
    }
}
