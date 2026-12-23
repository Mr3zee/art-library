package io.github.mr3zee.artlibrary.common.federation

import kotlinx.coroutines.runBlocking
import java.net.Inet6Address
import java.net.InetAddress
import java.net.UnknownHostException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertNull

/** The table of "Safe connections" in `docs/federation.md`. */
class EndpointResolverTest {
    private val host = domain("books.b.example")
    private val public = address("8.8.8.8")

    private fun address(text: String): InetAddress = checkNotNull(parseAddress(text)) { text }

    private fun resolver(vararg addresses: InetAddress, allowPrivate: Boolean = false, own: Set<InetAddress>? = null) =
        EndpointResolver(
            if (allowPrivate) setOf(AddressKind.PRIVATE, AddressKind.SHARED) else emptySet(), own?.let { { OwnAddresses.Known(it) } }, { addresses.toList() },
        )

    private fun problem(resolver: EndpointResolver, port: Int = 443): EndpointException.Problem? = try {
        runBlocking { resolver.resolve(host, port) }
        null
    } catch (e: EndpointException) {
        e.problem
    }

    /** The first and the last address of each range, and the public addresses next to it. */
    @Test
    fun forbidsEachRange() {
        val ranges = listOf(
            Triple(AddressKind.LOCAL, "0.0.0.0" to "0.255.255.255", listOf("1.0.0.0")),
            Triple(AddressKind.LOCAL, "127.0.0.0" to "127.255.255.255", listOf("126.255.255.255", "128.0.0.0")),
            Triple(AddressKind.LOCAL, "::" to "::1", listOf()),
            Triple(AddressKind.PRIVATE, "10.0.0.0" to "10.255.255.255", listOf("9.255.255.255", "11.0.0.0")),
            Triple(AddressKind.PRIVATE, "172.16.0.0" to "172.31.255.255", listOf("172.15.255.255", "172.32.0.0")),
            Triple(AddressKind.PRIVATE, "192.168.0.0" to "192.168.255.255", listOf("192.167.255.255", "192.169.0.0")),
            Triple(AddressKind.PRIVATE, "fc00::" to "fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff", listOf()),
            Triple(AddressKind.PRIVATE, "fec0::" to "feff:ffff:ffff:ffff:ffff:ffff:ffff:ffff", listOf()),
            Triple(AddressKind.SHARED, "100.64.0.0" to "100.127.255.255", listOf("100.63.255.255", "100.128.0.0")),
            Triple(AddressKind.LINK, "169.254.0.0" to "169.254.255.255", listOf("169.253.255.255", "169.255.0.0")),
            Triple(AddressKind.LINK, "fe80::" to "febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff", listOf()),
            Triple(AddressKind.RESERVED, "224.0.0.0" to "239.255.255.255", listOf("223.255.255.255")),
            Triple(AddressKind.RESERVED, "240.0.0.0" to "255.255.255.255", listOf()),
            Triple(AddressKind.RESERVED, "ff00::" to "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff", listOf()),
            Triple(AddressKind.SPECIAL, "192.0.0.0" to "192.0.0.255", listOf("191.255.255.255", "192.0.1.0")),
            Triple(AddressKind.SPECIAL, "192.0.2.0" to "192.0.2.255", listOf("192.0.1.255", "192.0.3.0")),
            Triple(AddressKind.SPECIAL, "198.18.0.0" to "198.19.255.255", listOf("198.17.255.255", "198.20.0.0")),
            Triple(AddressKind.SPECIAL, "198.51.100.0" to "198.51.100.255", listOf("198.51.99.255", "198.51.101.0")),
            Triple(AddressKind.SPECIAL, "203.0.113.0" to "203.0.113.255", listOf("203.0.112.255", "203.0.114.0")),
            Triple(AddressKind.SPECIAL, "192.88.99.0" to "192.88.99.255", listOf("192.88.98.255", "192.88.100.0")),
            Triple(AddressKind.SPECIAL, "2001::" to "2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff", listOf("2001:200::", "2000:ffff::1")),
            Triple(AddressKind.SPECIAL, "2001:db8::" to "2001:db8:ffff:ffff:ffff:ffff:ffff:ffff", listOf("2001:db7:ffff::", "2001:db9::")),
            Triple(AddressKind.SPECIAL, "3fff::" to "3fff:fff:ffff:ffff:ffff:ffff:ffff:ffff", listOf("3ffe:ffff::", "3fff:1000::")),
            Triple(AddressKind.SPECIAL, "100::" to "100::ffff:ffff:ffff:ffff", listOf()),
            Triple(AddressKind.IPV4_INSIDE_IPV6, "::2" to "::ffff:ffff", listOf()),
            Triple(AddressKind.IPV4_INSIDE_IPV6, "64:ff9b::" to "64:ff9b::ffff:ffff", listOf()),
            Triple(AddressKind.IPV4_INSIDE_IPV6, "64:ff9b:1::" to "64:ff9b:1:ffff:ffff:ffff:ffff:ffff", listOf()),
            Triple(AddressKind.IPV4_INSIDE_IPV6, "2002::" to "2002:ffff:ffff:ffff:ffff:ffff:ffff:ffff", listOf("2001:ffff::", "2003::")),
            // The rest of IPv6 has no global addresses, for example IPv4 addresses in the form of SIIT.
            Triple(AddressKind.RESERVED, "::ffff:0:808:808" to "1fff::1", listOf()),
            Triple(AddressKind.RESERVED, "4000::" to "5f00::1", listOf()),
        )
        for ((kind, range, neighbors) in ranges) {
            for (text in range.toList()) {
                assertEquals(kind, ForbiddenAddresses.kindOf(address(text).address), text)
                assertEquals(EndpointException.Problem.FORBIDDEN_ADDRESS, problem(resolver(address(text))), text)
            }
            for (text in neighbors) assertNull(problem(resolver(address(text))), text)
        }
        for (text in listOf("8.8.8.8", "2606:4700::1111", "2a00:1450::1")) assertNull(problem(resolver(address(text))), text)
    }

    /** The JDK makes an IPv4 address from these bytes, but a resolver can also give them as IPv6. */
    @Test
    fun forbidsIpv4AddressesInIpv6() {
        for (last in listOf(listOf(8, 8, 8, 8), listOf(127, 0, 0, 1))) {
            val bytes = ByteArray(10) + byteArrayOf(-1, -1) + last.map { it.toByte() }.toByteArray()
            assertEquals(AddressKind.IPV4_INSIDE_IPV6, ForbiddenAddresses.kindOf(bytes))
            val address = Inet6Address.getByAddress("x", bytes, -1)
            assertEquals(EndpointException.Problem.FORBIDDEN_ADDRESS, problem(resolver(address)))
        }
        assertEquals(EndpointException.Problem.FORBIDDEN_ADDRESS, problem(resolver(address("::ffff:10.0.0.1"))))
    }

    @Test
    fun rejectsANameWithOneForbiddenAddress() {
        for (addresses in listOf(arrayOf(public, address("10.0.0.1")), arrayOf(address("::1"), public))) {
            assertEquals(EndpointException.Problem.FORBIDDEN_ADDRESS, problem(resolver(*addresses)))
        }
    }

    @Test
    fun forbidsTheOwnAddress() {
        assertEquals(EndpointException.Problem.FORBIDDEN_ADDRESS, problem(resolver(public, own = setOf(public))))
        assertEquals(
            EndpointException.Problem.FORBIDDEN_ADDRESS,
            problem(resolver(address("10.0.0.1"), allowPrivate = true, own = setOf(address("10.0.0.1")))),
        )
    }

    @Test
    fun rejectsEachAddressWithoutTheOwnOnes() {
        val resolver = EndpointResolver(emptySet(), { OwnAddresses.NotKnown }, { listOf(public) })
        assertEquals(EndpointException.Problem.OWN_ADDRESS_NOT_KNOWN, problem(resolver))
        assertFailsWith<IllegalArgumentException> { OwnAddresses.Known(emptySet()) }
    }

    @Test
    fun warnsAtEachLossOfTheOwnAddresses() {
        var state: OwnAddresses = OwnAddresses.NotKnown
        var warnings = 0
        val watched = WatchedOwnAddresses({ state }) { warnings++ }
        val counts = listOf(OwnAddresses.NotKnown, OwnAddresses.NotKnown, OwnAddresses.Known(setOf(public)), OwnAddresses.NotKnown).map {
            state = it
            assertEquals(it, watched())
            warnings
        }
        assertEquals(listOf(1, 1, 1, 2), counts)
    }

    /** With split DNS, the own domain has a private address. It counts as the own one. */
    @Test
    fun findsTheOwnAddressesWithoutACheck() {
        val hosts = mapOf("b.example" to listOf(address("10.0.0.7")), "books.b.example" to listOf(public, address("::1")))
        fun find(vararg names: String) = runBlocking {
            OwnAddresses.lookUp(names.map(::domain).toSet()) { hosts[it] ?: throw UnknownHostException(it) }
        }
        val known = assertIs<OwnAddresses.Known>(find("b.example", "books.b.example"))
        assertEquals(hosts.values.flatten().toSet(), known.addresses)
        assertEquals(OwnAddresses.NotKnown, find("b.example", "c.example"))
    }

    /** A stranger lists the addresses of a third party, and one load would connect to each of them. */
    @Test
    fun givesOnlyFewAddresses() {
        fun v4(count: Int) = List(count) { address("8.8.8.$it") }
        fun v6(count: Int) = List(count) { address("2a00::${(it + 1).toString(16)}") }
        fun resolve(addresses: List<InetAddress>) = runBlocking { resolver(*addresses.toTypedArray()).resolve(host, 443) }.map { it.address }
        assertEquals(v4(2), resolve(v4(64)))
        assertEquals(v6(2) + v4(2), resolve(v6(30) + v4(30)))
        assertEquals(v4(1), resolve(v4(1) + v4(1)))
        assertEquals(EndpointException.Problem.TOO_MANY_ADDRESSES, problem(resolver(*v4(65).toTypedArray())))
        // The check covers also the addresses that the result doesn't have.
        assertEquals(EndpointException.Problem.FORBIDDEN_ADDRESS, problem(resolver(*(v4(63) + address("10.0.0.1")).toTypedArray())))
    }

    /** The services for virtual machines, also with the setting for private addresses. */
    @Test
    fun neverAllowsMetadataAddresses() {
        for (text in listOf(
            "169.254.169.254", "169.254.170.2", "169.254.170.23", "100.100.100.200", "192.0.0.192", "168.63.129.16",
            "fd00:ec2::254", "fd00:ec2::23", "fd20:ce::254", "fd00:c1::a9fe:a9fe", "fd00:42::42",
        )) {
            assertEquals(AddressKind.METADATA, ForbiddenAddresses.kindOf(address(text).address), text)
            assertEquals(EndpointException.Problem.FORBIDDEN_ADDRESS, problem(resolver(address(text), allowPrivate = true)), text)
        }
    }

    @Test
    fun allowsOnlyPrivateAddressesWithTheSetting() {
        for (text in listOf("10.0.0.1", "192.168.1.1", "100.64.0.1", "fd00::1")) {
            assertNull(problem(resolver(address(text), allowPrivate = true)), text)
        }
        for (text in listOf("127.0.0.1", "::1", "169.254.169.254", "fe80::1", "0.0.0.0", "224.0.0.1", "::10.0.0.1")) {
            assertEquals(EndpointException.Problem.FORBIDDEN_ADDRESS, problem(resolver(address(text), allowPrivate = true)), text)
        }
        val fromSettings = EndpointResolver.forSelfTest(allowPrivateAddresses = true)
        // RFC 6761: `localhost` is always local. It needs a dot to be a domain.
        assertEquals(null, FederationDomain.parse("localhost"))
        assertEquals(EndpointException.Problem.NO_ADDRESS, runBlocking {
            assertFailsWith<EndpointException> { fromSettings.resolve(domain(ENDPOINT_HOST), 443) }.problem
        })
    }

    @Test
    fun forbidsPortsOfSystemServices() {
        for (port in listOf(-1, 0, 22, 80, 442, 444, 1_023, 65_536)) {
            assertEquals(EndpointException.Problem.FORBIDDEN_PORT, problem(resolver(public), port), "$port")
        }
        for (port in listOf(443, 1_024, 8_443, 65_535)) assertNull(problem(resolver(public), port), "$port")
    }

    @Test
    fun reportsAMissingAddress() {
        assertEquals(EndpointException.Problem.NO_ADDRESS, problem(resolver()))
        assertEquals(
            EndpointException.Problem.NO_ADDRESS,
            problem(EndpointResolver(emptySet(), null, { throw UnknownHostException(it) })),
        )
    }

    /** DNS gives a local address to the second question. The endpoints keep the address of the first one. */
    @Test
    fun asksDnsOneTime() {
        val answers = ArrayDeque(listOf(listOf(public, address("8.8.4.4")), listOf(address("127.0.0.1"))))
        val resolver = EndpointResolver(emptySet(), null, { answers.removeFirst() })
        val endpoints = runBlocking { resolver.resolve(host, 8_443) }
        assertEquals(listOf(public, address("8.8.4.4")), endpoints.map { it.address })
        assertEquals(listOf("books.b.example:8443", "books.b.example:8443"), endpoints.map { it.toString() })
        assertEquals(1, answers.size)
    }
}
