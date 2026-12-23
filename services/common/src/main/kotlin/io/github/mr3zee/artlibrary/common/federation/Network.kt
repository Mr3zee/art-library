package io.github.mr3zee.artlibrary.common.federation

import com.google.common.net.InetAddresses
import io.grpc.Metadata
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.SocketAddress

/** A range of IP addresses, for example `10.0.0.0/8`. */
class Network private constructor(private val prefix: ByteArray, private val length: Int) {
    operator fun contains(address: InetAddress): Boolean = contains(address.address)

    internal operator fun contains(address: ByteArray): Boolean = address.size == prefix.size &&
        (0 until length).all { bit -> address.bit(bit) == prefix.bit(bit) }

    override fun toString() = "${InetAddress.getByAddress(prefix).hostAddress}/$length"

    companion object {
        /** Reads an address, or an address with `/` and the length of the prefix. Returns `null` for any other text. */
        fun parse(text: String): Network? {
            val address = parseAddress(text.substringBefore('/'))?.address ?: return null
            val bits = address.size * 8
            if ('/' !in text) return Network(address, bits)
            val length = text.substringAfter('/')
            if (length.length !in 1..3 || length.any { it !in '0'..'9' }) return null
            return of(address, length.toInt())
        }

        /** Returns `null` when the prefix is too long, or when [address] has bits after the prefix. */
        internal fun of(address: ByteArray, length: Int): Network? {
            if (length > address.size * 8 || (length until address.size * 8).any(address::bit)) return null
            return Network(address, length)
        }
    }
}

private fun ByteArray.bit(index: Int): Boolean = this[index / 8].toInt() shr (7 - index % 8) and 1 == 1

/** Reads an IP address and never asks DNS. */
internal fun parseAddress(text: String): InetAddress? =
    if ('%' !in text && InetAddresses.isInetAddress(text)) InetAddresses.forString(text) else null

/**
 * The source of a call.
 *
 * @property address the IPv4 address, or the IPv6 network with 64 bits, which is one home or one server
 * @property site the IPv4 address, or the IPv6 network with 48 bits. One customer often gets all 65,536 networks in it.
 */
internal data class Source(val address: String, val site: String)

/**
 * Finds the source of a call. The header `x-forwarded-for` counts only when the other end of the connection is one of
 * [trustedProxies].
 */
internal class SourceAddresses(private val trustedProxies: List<Network>) {
    /** For the self-test. */
    fun stateOf(headers: Metadata, connection: SocketAddress?): SourceState = sourceState(trustedProxies, headers, connection)

    fun of(headers: Metadata, connection: SocketAddress?): Source {
        var source = (connection as? InetSocketAddress)?.address ?: return Source("unknown", "unknown")
        val forwarded = headers.getAll(FORWARDED_FOR)?.flatMap { it.split(',') }.orEmpty()
        // Each proxy adds the address of its client at the end. A stranger can write only the first ones.
        for (text in forwarded.asReversed()) {
            if (trustedProxies.none { source in it }) break
            source = parseAddress(text.trim()) ?: break
        }
        if (source is Inet4Address) return Source(source.hostAddress, source.hostAddress)
        fun network(bytes: Int) = InetAddress.getByAddress(source.address.copyOf(bytes).copyOf(16)).hostAddress
        return Source("${network(8)}/64", "${network(6)}/48")
    }

    companion object {
        val FORWARDED_FOR: Metadata.Key<String> = Metadata.Key.of("x-forwarded-for", Metadata.ASCII_STRING_MARSHALLER)
    }
}
