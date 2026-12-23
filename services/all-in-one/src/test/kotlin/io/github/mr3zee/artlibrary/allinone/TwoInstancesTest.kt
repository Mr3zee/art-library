package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.friends.FriendCondition
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.catalog.encode
import io.github.mr3zee.artlibrary.catalog.stripes
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.friends.CopyResult
import io.github.mr3zee.artlibrary.client.friends.WishlistCopy
import io.github.mr3zee.artlibrary.client.suite.assertError
import io.github.mr3zee.artlibrary.domain.InviteLink
import io.github.mr3zee.artlibrary.domain.valueOrNull
import io.github.mr3zee.artlibrary.federation.TestInternet
import io.opentelemetry.api.OpenTelemetry
import java.awt.Color
import java.nio.file.Files
import javax.imageio.ImageIO
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

/** Two complete instances with the browser API of the visitor, TLS between them, and real databases. */
class TwoInstancesTest {
    private val internet = TestInternet(listOf("a.example", "b.example"))

    private inner class Instance(domain: String) : AutoCloseable {
        private val site = internet.Site(domain, { stack.port }, { stack.externalPort })
        val stack: RealStack = RealStack(
            configureFederation = { config ->
                config.copy(
                    domain = domain, publicEndpoint = site.endpoint, externalPort = 0,
                    keyFile = Files.createTempDirectory("federation-key").resolve("instance.key"),
                )
            },
            startsFederation = { internet.startFederation(it, OpenTelemetry.noop()) },
        )

        override fun close() {
            stack.close()
            site.close()
        }
    }

    private suspend fun GatewayClient.waitFor(isDone: (Friends) -> Boolean) =
        withTimeout(40.seconds) { while (!isDone(friends.getFriends())) delay(100.milliseconds) }

    @Test
    fun visitsAFriendOnAnotherInstance() = Instance("a.example").use { a ->
        Instance("b.example").use { b ->
            runBlocking {
                val ann = a.stack.client().also { it.register("ann") }
                val kim = b.stack.client().also { it.register("kim") }
                val link = assertNotNull(InviteLink.parse(kim.friends.createInvite().link, ownDomain = "a.example").valueOrNull())
                ann.friends.sendRequest(link.address.toString(), InviteTicket(link.code, link.keyId))
                for (client in listOf(ann, kim)) client.waitFor { it.friends.singleOrNull()?.condition == FriendCondition.OPEN }
                visit(a.stack, ann, kim)
            }
        }
    }

    private suspend fun visit(own: RealStack, ann: GatewayClient, kim: GatewayClient) {
        val image = kim.books.uploadCover(stripes(40, Color.RED to 30, Color.BLUE to 20).encode("png"), "image/png")
        val shelf = kim.library.getLibrary().shelves.first().id
        val (shown, secret) = listOf("Shown", "Secret").map { title ->
            kim.library.addItem(kim.books.createManual(ManualBookRequest(title, coverKey = image.key)).id, ItemTarget(ItemPlace.OnShelf(shelf), 99)).itemId
        }
        kim.library.addRead(shown, ReadRequest("2024", 8, "One\nTwo"))
        val friend = ann.friends.getFriends().friends.single()
        assertEquals("kim@b.example", friend.address)
        val before = own.storedData().filterKeys { it != "library.session" }

        val both = ann.visits.visit(friend.id)
        assertEquals(listOf("Shown", "Secret"), both.library?.items?.map { it.edition.title })
        kim.sharing.setHidden(secret, true)
        val room = ann.visits.visit(friend.id, both.version)
        val item = assertNotNull(room.library).items.single()
        assertEquals("One\nTwo", item.reads.single().review)
        assertNull(ann.visits.visit(friend.id, room.version).library)

        RawBrowser(own).use { browser ->
            browser.signIn("ann")
            val cover = assertNotNull(item.edition.cover)
            val answer = browser.get(cover.largeUrl)
            assertEquals(200, answer.statusCode())
            assertEquals("image/jpeg" to "private, max-age=900", answer.header("Content-Type") to answer.header("Cache-Control"))
            assertEquals(cover.width to cover.height, ImageIO.read(answer.body().inputStream()).let { it.width to it.height })
            assertEquals(404, browser.get(cover.largeUrl.replace(shown, secret)).statusCode())
            val text = browser.get("/api/v1/friends/${friend.id}/library").text
            for (hidden in listOf(secret, "Secret", image.key, "/covers/")) assertFalse(hidden in text, hidden)
        }
        assertEquals(before, own.storedData().filterKeys { it != "library.session" })
        assertEquals(emptySet(), own.storedCovers())

        kim.sharing.setSwitches(SharingSwitches.DEFAULT.copy(showReviews = false))
        assertNull(ann.visits.visit(friend.id).library?.items?.single()?.reads?.single()?.review)
        assertIs<CopyResult.Added>(WishlistCopy(ann.books, ann.library).copy(item.edition, ann.library.getLibrary()))

        kim.friends.removeFriend(kim.friends.getFriends().friends.single().id)
        assertError(404, ApiErrorCode.NOT_FRIENDS) { ann.visits.visit(friend.id, room.version) }
    }
}
