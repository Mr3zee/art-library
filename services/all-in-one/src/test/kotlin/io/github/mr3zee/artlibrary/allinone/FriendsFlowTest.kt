package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.FriendCondition
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.LetterKind
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.VisitResponse
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.catalog.FOX_ISBN
import io.github.mr3zee.artlibrary.catalog.encode
import io.github.mr3zee.artlibrary.catalog.stripes
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.friends.CopyResult
import io.github.mr3zee.artlibrary.client.friends.WishlistCopy
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.suite.assertError
import io.github.mr3zee.artlibrary.domain.InviteLink
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import java.awt.Color
import java.net.http.HttpResponse
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

/** Two accounts with their own sessions on one instance. The rules of single calls are in the shared suites. */
class FriendsFlowTest {
    private val png = stripes(40, Color.RED to 30, Color.BLUE to 20).encode("png")

    /** [stackTest] with a second account, whose browser is the second parameter. */
    private fun friendsTest(test: suspend RealStack.(ann: GatewayClient, bob: GatewayClient) -> Unit) = stackTest { ann ->
        val bob = client()
        bob.register("bob")
        test(ann, bob)
    }

    /** Bob becomes a friend of Ann. Returns the ID of Ann in the address book of Bob. */
    private suspend fun befriend(ann: GatewayClient, bob: GatewayClient): String {
        bob.friends.sendRequest("ann")
        ann.friends.acceptLetter(ann.friends.getFriends().letters.single().id)
        ann.confirmWhatFriendsSee()
        return bob.friends.getFriends().friends.single().id
    }

    private suspend fun GatewayClient.addBook(book: ManualBookRequest, isOnCart: Boolean = false): String {
        val place = if (isOnCart) ItemPlace.Cart else ItemPlace.OnShelf(library.getLibrary().shelves.first().id)
        return library.addItem(books.createManual(book).id, ItemTarget(place, Int.MAX_VALUE)).itemId
    }

    private fun VisitResponse.room(): VisitedLibrary = assertNotNull(library)
    private fun VisitedLibrary.titles() = items.map { it.record.title }

    @Test
    fun requestByAddressOpensBothDoors() = friendsTest { ann, bob ->
        val sent = bob.friends.sendRequest(" ann ").sentRequests.single()
        assertEquals("ann", sent.address)
        val letter = ann.friends.getFriends().letters.single()
        assertEquals("bob", letter.address)

        val friendOfAnn = ann.friends.acceptLetter(letter.id).friends.single()
        val friendOfBob = bob.friends.getFriends().friends.single()
        assertEquals(sent.id, friendOfBob.id)
        assertEquals(listOf(FriendCondition.OPEN, FriendCondition.OPEN), listOf(friendOfAnn, friendOfBob).map { it.condition })
        assertEquals("ann", bob.visits.visit(friendOfBob.id).room().ownerDisplayName)
        assertEquals("bob", ann.visits.visit(friendOfAnn.id).room().ownerDisplayName)
    }

    @Test
    fun inviteLinkOpensTheDoorAtOnce() = friendsTest { ann, bob ->
        val text = ann.friends.createInvite().link
        assertTrue(text.startsWith("http://localhost:8480/invite#to=ann&code="))
        val link = assertNotNull(InviteLink.parse(text, ownDomain = null).valueOrNull())

        val friend = bob.friends.sendRequest(link.address.toString(), InviteTicket(link.code, link.keyId)).friends.single()
        assertEquals("ann", bob.visits.visit(friend.id).room().ownerDisplayName)
        assertEquals(LetterKind.INVITE_USED, ann.friends.getFriends().letters.single().kind)
    }

    @Test
    fun visitorSeesExactlyTheVisibleLibrary() = friendsTest { ann, bob ->
        val friend = befriend(ann, bob)
        val shown = ann.addBook(ManualBookRequest("Shown"))
        val secret = ann.addBook(ManualBookRequest("Secret title"))
        ann.addBook(ManualBookRequest("Wish"), isOnCart = true)
        for (item in listOf(shown, secret)) ann.library.addRead(item, ReadRequest("2024", 32, "Review of $item"))
        var room = bob.visits.visit(friend)
        assertEquals(listOf("Shown", "Secret title", "Wish"), room.room().titles())

        /** The open room of Bob asks with its version. */
        suspend fun refresh(): VisitedLibrary = bob.visits.visit(friend, room.version).also {
            assertNotEquals(room.version, it.version)
            room = it
        }.room()

        ann.library.setOpinion(shown, OpinionRequest(17, "Review of the unfinished book"))
        assertEquals(VisitedOpinion(17, "Review of the unfinished book"), refresh().items.first().opinion)
        ann.library.setOpinion(secret, OpinionRequest(18, "Review of the secret book"))
        refresh()

        ann.sharing.setHidden(secret, true)
        assertEquals(listOf("Shown", "Wish"), refresh().titles())
        val switches = SharingSwitches.DEFAULT
        ann.sharing.setSwitches(switches.copy(showReviews = false))
        val read = refresh().items.first().reads.single()
        assertEquals(Triple("2024", 32, null), Triple(read.date, read.ratingQuarters, read.review))
        ann.sharing.setSwitches(switches.copy(showReviews = false, showWishlist = false))
        assertEquals(listOf("Shown"), refresh().titles())
        assertNull(room.room().cart)
        assertEquals(VisitResponse(room.version), bob.visits.visit(friend, room.version))

        RawBrowser(this).use { browser ->
            browser.signIn("bob")
            val answer = browser.get("/api/v1/friends/$friend/library?wing=BOOKS")
            assertEquals("no-store", answer.header("Cache-Control"))
            for (hidden in listOf(secret, "Secret", "Review", "Wish", "hidden")) assertFalse(hidden in answer.text, hidden)
            assertEquals(VisitedOpinion(17), room.room().items.single().opinion)
            // With no visible value, the answer is the same as without an opinion.
            ann.sharing.setSwitches(switches.copy(showRatings = false, showReviews = false))
            assertNull(refresh().items.first().opinion)
            val withOpinion = browser.get("/api/v1/friends/$friend/library?wing=BOOKS").text
            ann.library.setOpinion(shown, OpinionRequest())
            assertEquals(withOpinion, browser.get("/api/v1/friends/$friend/library?wing=BOOKS").text)
        }
        // The owner still sees everything.
        assertEquals(3, ann.library.getLibrary().items.size)
        assertTrue(ann.library.getLibrary().items.single { it.id == secret }.hidden)
    }

    /** The room has more than one page. The owner changes it while the visitor reads. */
    @Test
    fun visitDuringChangesIsNeverMixed() = friendsTest { ann, bob ->
        val friend = befriend(ann, bob)
        val review = "ж".repeat(10_000)
        val items = List(60) { number ->
            ann.addBook(ManualBookRequest("Book $number")).also { ann.library.addRead(it, ReadRequest("2024", review = review)) }
        }
        val counts = mutableListOf<Int>()
        var changes = 0
        val visitDuringChanges = CompletableDeferred<Unit>()
        coroutineScope {
            val owner = launch {
                // The first and the last book are in different pages. The changes go on until a visit works between them.
                while (changes < 40 || !visitDuringChanges.isCompleted) {
                    val isHidden = changes % 4 == 0
                    ann.sharing.setHidden(items.first(), isHidden)
                    ann.sharing.setHidden(items.last(), isHidden)
                    changes += 2
                    delay(200.milliseconds)
                }
                ann.sharing.setHidden(items.first(), false)
                ann.sharing.setHidden(items.last(), false)
            }
            withTimeout(60.seconds) {
                while (owner.isActive) try {
                    val changesBefore = changes
                    val room = bob.visits.visit(friend).room()
                    assertEquals(room.items.map { it.id }, room.shelves.single().itemIds)
                    counts += room.items.size
                    if (changesBefore > 0) visitDuringChanges.complete(Unit)
                } catch (e: GatewayException) {
                    assertEquals(ApiErrorCode.FRIEND_LIBRARY_CHANGED, e.error?.code, "$e")
                }
            }
        }
        assertTrue(visitDuringChanges.isCompleted)
        assertEquals(emptySet(), counts.toSet() - setOf(58, 59, 60))
        assertEquals(60, bob.visits.visit(friend).room().items.size)
    }

    @Test
    fun endOfFriendshipClosesTheRoom() = friendsTest { ann, bob ->
        val ends = listOf<suspend () -> Unit>(
            { ann.friends.removeFriend(ann.friends.getFriends().friends.single().id) },
            { bob.friends.removeFriend(bob.friends.getFriends().friends.single().id) },
            { ann.friends.addBlock(BlockTarget.Address("bob")) },
        )
        val cover = ann.books.uploadCover(png, "image/png")
        ann.addBook(ManualBookRequest("Mine", coverKey = cover.key))
        RawBrowser(this).use { browser ->
            browser.signIn("bob")
            for (end in ends) {
                val friend = befriend(ann, bob)
                val room = bob.visits.visit(friend)
                val url = assertNotNull(room.room().items.single().record.cover).largeUrl
                assertEquals(200, browser.get(url).statusCode())
                end()
                assertError(404, ApiErrorCode.NOT_FRIENDS) { bob.visits.visit(friend, room.version) }
                assertEquals(404, browser.get(url).statusCode())
                assertEquals(emptyList(), bob.friends.getFriends().friends)
                assertEquals(emptyList(), ann.friends.getFriends().friends)
            }
        }
    }

    /** All parts of an answer, except the time. */
    private fun HttpResponse<ByteArray>.parts() = Triple(statusCode(), headers().map() - "date", text)

    @Test
    fun coversComeOnlyForVisibleBooks() = friendsTest { ann, bob ->
        val friend = befriend(ann, bob)
        val cover = ann.books.uploadCover(png, "image/png")
        val book = ann.addBook(ManualBookRequest("Mine", coverKey = cover.key))
        val plain = ann.addBook(ManualBookRequest("Without a cover"))
        val visited = assertNotNull(bob.visits.visit(friend).room().items.first().record.cover)
        assertEquals("/api/v1/friends/$friend/items/$book/cover", visited.largeUrl)
        assertEquals(cover.width to cover.height, visited.width to visited.height)

        RawBrowser(this).use { browser ->
            assertEquals(401, browser.get(visited.largeUrl).statusCode())
            browser.signIn("bob")
            val own = browser.get(cover.coverUrl).body()
            for (url in listOf(visited.smallUrl, visited.mediumUrl, visited.largeUrl)) {
                val answer = browser.get(url)
                assertEquals(200, answer.statusCode())
                assertContentEquals(own, answer.body())
                assertEquals("image/jpeg", answer.header("Content-Type"))
                assertEquals("private, max-age=900", answer.header("Cache-Control"))
                assertEquals("nosniff", answer.header("X-Content-Type-Options"))
                assertNull(answer.header("ETag"))
                assertFalse(cover.key in "${answer.headers().map()}")
            }
            val room = browser.get("/api/v1/friends/$friend/library?wing=BOOKS").text
            assertFalse(cover.key in room || "/covers/" in room, room)

            ann.sharing.setHidden(book, true)
            val friendOfAnn = ann.friends.getFriends().friends.single().id
            val urls = listOf(friend to book, friend to plain, friend to "wrong", "wrong" to book, friendOfAnn to book)
            val missing = urls.map { (id, item) -> browser.get("/api/v1/friends/$id/items/$item/cover").parts() }
            assertEquals(404, missing.first().first)
            assertEquals(1, missing.distinct().size, "$missing")
        }
    }

    @Test
    fun visitorCopiesBooksToTheOwnCart() = friendsTest { ann, bob ->
        val friend = befriend(ann, bob)
        val cover = ann.books.uploadCover(png, "image/png")
        val shelf = ItemPlace.OnShelf(ann.library.getLibrary().shelves.first().id)
        ann.library.addItem(ann.books.lookup(FOX_ISBN).id, ItemTarget(shelf, 0))
        ann.addBook(ManualBookRequest("matilda!", isbn13 = MATILDA_ISBN))
        ann.addBook(ManualBookRequest("Family recipes", authors = listOf("Granny"), coverKey = cover.key))
        val before = ann.library.getLibrary()

        val copy = WishlistCopy(bob.books, bob.library, bob.visits)
        val (fox, matilda, recipes) = bob.visits.visit(friend).room().items
        assertNotNull(recipes.record.cover)
        for (book in listOf(fox, matilda, recipes)) {
            assertIs<CopyResult.Added>(copy.copy(friend, book, bob.library.getLibrary()))
        }

        val own = bob.library.getLibrary()
        assertEquals(3, own.cart.size)
        val copies = own.cart.map { id -> own.editions.single { it.id == own.items.single { item -> item.id == id }.recordId } }
        assertEquals(listOf(BookSource.OPEN_LIBRARY, BookSource.OPEN_LIBRARY, BookSource.MANUAL), copies.map { it.source })
        assertEquals(listOf(FOX, "Matilda", "Family recipes"), copies.map { it.title })
        assertEquals(cover.width to cover.height, copies.last().cover?.let { it.width to it.height })
        // Another user of the instance doesn't find the copy.
        val dan = client().also { it.register("dan") }
        assertEquals(emptyList(), dan.books.search("Family recipes").filter { it.title == "Family recipes" })
        assertEquals(before, ann.library.getLibrary())
    }

    /** P-049. */
    @Test
    fun visitStoresNothing() = friendsTest { ann, bob ->
        val friend = befriend(ann, bob)
        val cover = ann.books.uploadCover(png, "image/png")
        ann.addBook(ManualBookRequest("Mine", coverKey = cover.key))
        val library = ann.library.getLibrary()
        val friends = ann.friends.getFriends()
        RawBrowser(this).use { browser ->
            browser.signIn("bob")
            val stored = storedData()
            assertTrue(stored.getValue("federation.friendship").size == 2 && stored.getValue("library.item").size == 1, "${stored.keys}")

            val room = bob.visits.visit(friend)
            bob.visits.visit(friend, room.version)
            assertEquals(200, browser.get(assertNotNull(room.room().items.single().record.cover).largeUrl).statusCode())
            assertEquals(stored, storedData())
        }
        assertEquals(library, ann.library.getLibrary())
        assertEquals(friends, ann.friends.getFriends())
    }

    /** P-046: every byte of each answer is equal, except the date, the random ID, and the name in the request. */
    @Test
    fun answersTellNothingAboutTheRecipient() = friendsTest { _, bob ->
        val cat = client().also { it.register("cat") }
        client().register("dan")
        val wrongCode = ""","invite":{"code":"${"a".repeat(26)}"}"""
        bob.friends.addBlock(BlockTarget.Address("ann"))

        RawBrowser(this).use { browser ->
            browser.signIn("ann")
            // Cat declines the request.
            browser.post("/api/v1/friends/requests", """{"address":"cat"}""")
            cat.friends.declineLetter(cat.friends.getFriends().letters.single().id)
            val declined = assertNotNull(ID.find(browser.get("/api/v1/friends").text)).value
            browser.delete("/api/v1/friends/requests/$declined")

            val recipients = listOf("bob" to "", "bob" to wrongCode, "cat" to "", "dan" to "", "dan" to wrongCode, "eve" to "", "eve" to wrongCode)
            val answers = recipients.map { (name, invite) ->
                val body = """{"address":"$name"$invite}"""
                val sent = browser.post("/api/v1/friends/requests", body)
                val id = assertNotNull(ID.find(sent.text), sent.text).value
                val all = listOf(sent, browser.get("/api/v1/friends"), browser.post("/api/v1/friends/requests", """{"address":"$name"}""")) +
                    List(2) { browser.delete("/api/v1/friends/requests/$id") }
                all.map { answer ->
                    answer.parts().let { it.copy(third = it.third.replace(id, "ID").replace("\"$name\"", "\"NAME\"")) }
                }
            }
            assertEquals(listOf(200, 200, 200, 200, 404), answers.first().map { it.first })
            assertEquals(1, answers.distinct().size, answers.joinToString("\n"))
        }
    }

    @Test
    fun ownLibraryWorksWithoutFederation() = friendsTest { ann, bob ->
        val friend = befriend(ann, bob)
        val book = ann.addBook(ManualBookRequest("Mine"))
        RawBrowser(this).use { browser ->
            browser.signIn("bob")
            stopFederation()
            assertEquals(200, browser.get("/api/v1/ready").statusCode())
            ann.library.addRead(book, ReadRequest("2024"))
            ann.sharing.setHidden(book, true)
            ann.sharing.setSwitches(SharingSwitches.DEFAULT)
            assertEquals(1, ann.library.getLibrary().items.size)

            assertUnavailable { bob.friends.getFriends() }
            assertUnavailable { bob.friends.sendRequest("ann") }
            assertUnavailable { bob.friends.createInvite() }
            assertUnavailable { bob.visits.visit(friend) }
            assertEquals(503, browser.get("/api/v1/friends/$friend/items/$book/cover").statusCode())
            assertEquals(503, browser.get("/.well-known/art-library").statusCode())

            startFederation()
            waitUntil { browser.get("/api/v1/friends").statusCode() == 200 }
            assertEquals(emptyList(), bob.visits.visit(friend).room().items)
            // The instance has no domain.
            assertEquals(404, browser.get("/.well-known/art-library").statusCode())
        }
    }

    private companion object {
        val ID = Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")
    }
}
