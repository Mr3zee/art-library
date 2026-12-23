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
        proxies(trusted).sourceOf(checkNotNull(parseAddress(peer)), forwardedFor.toList()).address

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
        val source = proxies("::1").sourceOf(parseAddress("::1"), listOf("2001:db8:1:2:3:4:5:6"))
        assertEquals("2001:db8:1:2:0:0:0:0/64", source.address)
        assertEquals("2001:db8:1:0:0:0:0:0/48", source.site)
        val neighbor = proxies(null).sourceOf(parseAddress("2001:db8:1:3::1"), emptyList())
        assertEquals("2001:db8:1:3:0:0:0:0/64", neighbor.address)
        assertEquals(source.site, neighbor.site)
    }

    @Test
    fun ipv4InsideIpv6IsIpv4() {
        for (text in listOf("::ffff:203.0.113.9", "::ffff:cb00:7109", "0:0:0:0:0:FFFF:203.0.113.9")) {
            val source = proxies("10.0.0.1").sourceOf(parseAddress("::ffff:10.0.0.1"), listOf(text))
            assertEquals(RequestSource("203.0.113.9", "203.0.113.9"), source, text)
        }
    }

    @Test
    fun requestsWithoutAnAddressShareOneSource() {
        assertEquals(RequestSource.UNKNOWN, proxies("0.0.0.0/1,128.0.0.0/1").sourceOf(null, listOf("203.0.113.9")))
    }

    @Test
    fun rejectsWrongConfiguration() {
        for (text in listOf("localhost", "10.0.0.1/8", "10.0.0.0/33", "10.0.0.0/8,", "10.0.0.1 10.0.0.2", "0.0.0.0/0", "::/0", "::/00", "*")) {
            val message = assertFailsWith<StartupException>(text) { proxies(text) }.message.orEmpty()
            assertContains(message, "PROXIES must be a list")
        }
        assertEquals("203.0.113.9", source(" 10.0.0.1 , ::1 ", "::1", "203.0.113.9"))
    }

    @Test
    fun textHasNoAddress() {
        assertEquals("RequestSource", RequestSource("203.0.113.9", "203.0.113.9").toString())
    }
}
