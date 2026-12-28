package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class FriendRulesTest {
    private val code = "abcdefghijklmnopqrstuvwxyz"
    private val key = "234567abcdefghijklmnopqrst"

    @Test
    fun readsAddress() {
        assertValid(FriendAddress("kim", "b.example"), FriendAddress.parse(" kim@b.example\n"))
        assertValid(FriendAddress("kim", null), FriendAddress.parse("kim"))
        assertValid(FriendAddress("kim", "xn--bcher-kva.example"), FriendAddress.parse("kim@xn--bcher-kva.example"))
        assertEquals("kim@b.example", FriendAddress("kim", "b.example").toString())
        assertEquals("kim", FriendAddress("kim", null).toString())
    }

    @Test
    fun rejectsWrongDomain() {
        val wrong = listOf(
            "", "b", "B.example", "b.example.", ".b.example", "b..example", "b.example:443", "b.example/x", "bücher.example",
            "-b.example", "b-.example", "192.0.2.1", "[::1]", "b_c.example", "kim@b.example", " b.example", "b.example\u0000",
            "a".repeat(64) + ".example",
        )
        for (domain in wrong) {
            assertInvalid(ValidationError.WRONG_FORMAT, validateInstanceDomain(domain))
            assertInvalid(ValidationError.WRONG_FORMAT, FriendAddress.parse("kim@$domain!"))
        }
        assertInvalid(ValidationError.TOO_LONG, validateInstanceDomain("a.".repeat(130) + "example"))
    }

    @Test
    fun matchesPatterns() {
        val exact = DomainPattern("b.example", withSubdomains = false)
        val all = DomainPattern("b.example", withSubdomains = true)
        assertValid(exact, DomainPattern.parse("b.example"))
        assertValid(all, DomainPattern.parse("*.b.example"))
        assertValid(DomainPattern("example", withSubdomains = true), DomainPattern.parse("*.example"))
        for (text in listOf("*", "*.", "example", "*.*.example", "b.*", "*b.example")) {
            assertInvalid(ValidationError.WRONG_FORMAT, DomainPattern.parse(text))
        }
        assertTrue(exact.matches("b.example"))
        assertFalse(exact.matches("a.b.example"))
        assertTrue(all.matches("b.example") && all.matches("a.b.example"))
        assertFalse(all.matches("ab.example"))
    }

    @Test
    fun readsItsOwnInviteLink() {
        val remote = InviteLink(FriendAddress("kim", "b.example"), code, key)
        val text = "https://b.example/invite#to=kim@b.example&key=$key&code=$code"
        assertEquals(text, remote.toText("http://localhost:8480"))
        for (ownDomain in listOf(null, "a.example")) {
            assertValid(remote, InviteLink.parse(" $text\n", ownDomain))
            assertValid(remote, InviteLink.parse(text.replace("@", "%40"), ownDomain))
        }
        assertFalse(code in remote.toString())

        val local = InviteLink(FriendAddress("kim", null), code, keyId = null)
        assertEquals("http://localhost:8480/invite#to=kim&code=$code", local.toText("http://localhost:8480/"))
    }

    @Test
    fun linkWithoutDomainKeepsItsOrigin() {
        val text = "http://192.168.1.5:8480/invite#to=kim&code=$code"
        val link = InviteLink(FriendAddress("kim", null), code, keyId = null, origin = "http://192.168.1.5:8480")
        assertValid(link, InviteLink.parse(text, ownDomain = null))
        // On an instance with a domain, `kim` is another person.
        assertInvalid(ValidationError.OTHER_INSTANCE, InviteLink.parse(text, ownDomain = "a.example"))
    }

    @Test
    fun rejectsIncompleteInviteLink() {
        val wrong = listOf(
            "",
            "kim@b.example",
            "https://b.example/invite#to=kim@b.example&code=$code",
            "https://b.example/invite#to=kim@b.example&key=$key",
            "https://b.example/invite#to=kim@b.example&key=$key&code=short",
            "https://b.example/invite#to=kim@b.example&key=$key&code=$code&to=eve@b.example",
            "http://b.example/invite#to=kim@b.example&key=$key&code=$code",
            "https://b.example/other#to=kim@b.example&key=$key&code=$code",
            // The link shows one domain and has the address of another one.
            "https://b.example/invite#to=kim@c.example&key=$key&code=$code",
        )
        for (text in wrong) assertInvalid(ValidationError.WRONG_FORMAT, InviteLink.parse(text, ownDomain = null))
    }

    @Test
    fun comparesTitles() {
        assertTrue(isSameTitle("The Hitchhiker's Guide", " the hitchhiker’s  guide!"))
        assertFalse(isSameTitle("Dune", "Dune Messiah"))
        assertTrue(isSameTitle("?!", "?!"))
        assertFalse(isSameTitle("?!", "..."))
        assertFalse(isSameTitle("?!", "Dune"))
    }

    @Test
    fun comparesAuthors() {
        assertTrue(canHaveSameAuthor(listOf("J. R. R. Tolkien"), listOf("Editor", "TOLKIEN, John")))
        assertFalse(canHaveSameAuthor(listOf("J. K. Rowling"), listOf("J. R. R. Tolkien")))
        assertTrue(canHaveSameAuthor(listOf("李白"), listOf("李白")))
        // Nothing to compare.
        assertTrue(canHaveSameAuthor(emptyList(), listOf("Tolkien")))
        assertTrue(canHaveSameAuthor(listOf("Tolkien"), listOf("X.")))
    }
}
