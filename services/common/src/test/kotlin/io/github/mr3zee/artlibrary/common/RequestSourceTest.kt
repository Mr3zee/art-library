package io.github.mr3zee.artlibrary.common

import io.github.mr3zee.artlibrary.common.federation.parseAddress
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class RequestSourceTest {
    private fun proxies(text: String?) =
        TrustedProxies.fromEnvironment("PROXIES", Environment(text?.let { mapOf("PROXIES" to it) }.orEmpty()))

    private fun source(trusted: String?, peer: String, vararg forwardedFor: String): String =
        proxies(trusted).find(checkNotNull(parseAddress(peer)), forwardedFor.toList()).source.address

    @Test
    fun strangerCannotSelectTheSource() {
        assertEquals("203.0.113.9", source(null, "203.0.113.9", "198.51.100.1"))
        assertEquals("127.0.0.1", source(null, "127.0.0.1", "198.51.100.1"))
        assertEquals("203.0.113.9", source("10.0.0.0/8", "203.0.113.9", "10.0.0.1, 198.51.100.1"))
        // The stranger wrote the first address, and the proxy added the second one.
        assertEquals("203.0.113.9", source("10.0.0.0/8", "10.0.0.1", "198.51.100.1, 203.0.113.9"))
        assertEquals("203.0.113.9", source("10.0.0.0/8", "10.0.0.1", "10.0.0.7, 203.0.113.9"))
        assertEquals("203.0.113.9", source("10.0.0.0/8", "10.0.0.1", "198.51.100.1", "203.0.113.9"))
    }

    @Test
    fun readsTheChainOfProxies() {
        assertEquals("10.0.0.1", source("10.0.0.0/8", "10.0.0.1"))
        assertEquals("203.0.113.9", source("10.0.0.0/8", "10.0.0.1", "203.0.113.9"))
        val two = "10.0.0.1,192.0.2.0/24"
        assertEquals("203.0.113.9", source(two, "10.0.0.1", "198.51.100.1, 203.0.113.9 ,192.0.2.5"))
        assertEquals("203.0.113.9", source(two, "10.0.0.1", "198.51.100.1,203.0.113.9", "192.0.2.5"))
        // Each address is a trusted proxy.
        assertEquals("192.0.2.6", source(two, "10.0.0.1", "192.0.2.6, 192.0.2.5"))
    }

    @Test
    fun stopsAtTextThatIsNoAddress() {
        for (text in listOf("", "unknown", "example.org", "203.0.113.9:80", "[2001:db8::1]", "fe80::1%eth0", "1.2.3", "999.1.1.1", "for=1.2.3.4")) {
            assertEquals("10.0.0.1", source("10.0.0.0/8", "10.0.0.1", text), text)
            // The addresses before the text have no trusted writer.
            assertEquals("10.0.0.2", source("10.0.0.0/8", "10.0.0.1", "198.51.100.1, $text, 10.0.0.2"), text)
        }
    }

    @Test
    fun countsNetworksOfIpv6() {
        val source = proxies("::1").find(parseAddress("::1"), listOf("2001:db8:1:2:3:4:5:6")).source
        assertEquals("2001:db8:1:2:0:0:0:0/64", source.address)
        assertEquals("2001:db8:1:0:0:0:0:0/48", source.site)
        val neighbor = proxies(null).find(parseAddress("2001:db8:1:3::1"), emptyList()).source
        assertEquals("2001:db8:1:3:0:0:0:0/64", neighbor.address)
        assertEquals(source.site, neighbor.site)
    }

    @Test
    fun ipv4InsideIpv6IsIpv4() {
        for (text in listOf("::ffff:203.0.113.9", "::ffff:cb00:7109", "0:0:0:0:0:FFFF:203.0.113.9")) {
            val source = proxies("10.0.0.1").find(parseAddress("::ffff:10.0.0.1"), listOf(text)).source
            assertEquals(RequestSource("203.0.113.9", "203.0.113.9"), source, text)
        }
    }

    @Test
    fun requestsWithoutAnAddressShareOneSource() {
        assertEquals(RequestSource.UNKNOWN, proxies("10.0.0.0/8").find(null, listOf("203.0.113.9")).source)
    }

    @Test
    fun rejectsWrongConfiguration() {
        for (text in listOf("localhost", "10.0.0.1/8", "10.0.0.0/33", "10.0.0.0/8,", "10.0.0.1 10.0.0.2", "*")) {
            val message = assertFailsWith<StartupException>(text) { proxies(text) }.message.orEmpty()
            assertContains(message, "PROXIES must be a list")
        }
        assertEquals("203.0.113.9", source(" 10.0.0.1 , ::1 ", "::1", "203.0.113.9"))
    }

    /** Several large networks can cover all addresses. */
    @Test
    fun rejectsLargeNetworks() {
        for (text in listOf("0.0.0.0/0", "::/0", "::/00", "0.0.0.0/1,128.0.0.0/1", "10.0.0.0/7", "2000::/15", "fc00::/7")) {
            val message = assertFailsWith<StartupException>(text) { proxies(text) }.message.orEmpty()
            assertContains(message, "too large")
        }
        proxies("10.0.0.0/8,fd00::/16")
    }

    /** NAT64 puts all IPv4 addresses into one network with 96 bits. */
    @Test
    fun countsTheIpv4AddressOfNat64() {
        for (address in listOf("203.0.113.9", "203.0.113.10")) {
            assertEquals(RequestSource(address, address), proxies(null).find(parseAddress("64:ff9b::$address"), emptyList()).source)
        }
        assertEquals("64:ff9b:1:0:0:0:0:0/64", source(null, "64:ff9b:1::203.0.113.9"))
    }

    /**
     * nginx in a container of the Compose project. Docker forwards some clients of a published port from the address of the bridge.
     * These clients can write any address into the header.
     */
    @Test
    fun clientBehindTheBridgeCannotSelectTheSource() {
        val bridge = "172.30.0.1"
        val nginx = "172.30.0.250"
        // The setup of README.md: nginx replaces the header, and only nginx is trusted.
        assertEquals(bridge, source(nginx, nginx, bridge))
        assertEquals("203.0.113.9", source(nginx, nginx, "203.0.113.9"))
        // Also when nginx adds the address to the header of the client.
        assertEquals(bridge, source(nginx, nginx, "198.51.100.1, $bridge"))
        // The reason for the setup: with the complete network, the client selects its source.
        assertEquals("198.51.100.1", source("172.30.0.0/24", nginx, "198.51.100.1, $bridge"))
    }

    @Test
    fun findsProxyThatDoesNotNameItsClient() {
        fun isComplete(peer: String, vararg header: String) =
            proxies("10.0.0.0/8").find(parseAddress(peer), header.toList()).isComplete
        for (header in listOf("", "203.0.113.9:80", "unknown", "203.0.113.9:80, 10.0.0.2")) {
            assertEquals(false, isComplete("10.0.0.1", header), header)
        }
        assertEquals(false, isComplete("10.0.0.1"))
        assertEquals(true, isComplete("10.0.0.1", "unknown, 203.0.113.9"))
        // The user is on the host of the proxy.
        assertEquals(true, isComplete("10.0.0.1", "10.0.0.2"))
        assertEquals(true, isComplete("203.0.113.9"))
        assertEquals(true, isComplete("203.0.113.9", "unknown"))
    }

    @Test
    fun textHasNoAddress() {
        assertEquals("RequestSource", RequestSource("203.0.113.9", "203.0.113.9").toString())
    }
}
