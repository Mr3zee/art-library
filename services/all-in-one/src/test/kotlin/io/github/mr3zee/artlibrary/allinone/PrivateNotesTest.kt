package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.client.deleteItem
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.catalog.FOX_ISBN
import io.github.mr3zee.artlibrary.catalog.encode
import io.github.mr3zee.artlibrary.catalog.stripes
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.friends.CopyResult
import io.github.mr3zee.artlibrary.client.friends.WishlistCopy
import io.github.mr3zee.artlibrary.client.library
import java.awt.Color
import java.net.http.HttpResponse
import java.net.URLEncoder
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** A part of all private notes in these tests. */
const val PRIVATE_MARKER = "Canarynotes"

/** The complete private library of an owner: each kind of item, and more than one page for a visitor. */
class PrivateLibrary(private val owner: GatewayClient) {
    /** The IDs of all items: visible, hidden, and on the cart. */
    lateinit var items: List<String>
        private set

    suspend fun fill() {
        val cover = owner.books.uploadCover(stripes(40, Color.RED to 30, Color.BLUE to 20).encode("png"), "image/png").key
        val shelf = ItemPlace.OnShelf(owner.library.getLibrary().shelves.first().id)
        suspend fun add(title: String, place: ItemPlace = shelf, coverKey: String? = null) =
            owner.library.addItem(owner.books.createManual(ManualBookRequest(title, coverKey = coverKey)).id, ItemTarget(place, Int.MAX_VALUE)).itemId

        val shown = add("Shown", coverKey = cover)
        owner.library.setOpinion(shown, OpinionRequest(17, "Too slow"))
        val public = owner.library.addItem(owner.books.lookup(FOX_ISBN).id, ItemTarget(shelf, Int.MAX_VALUE)).itemId
        // One page has at most 384 KiB of reviews.
        val long = List(22) { number ->
            add("Long $number").also { owner.library.addRead(it, ReadRequest("2024", 32, "ж".repeat(10_000))) }
        }
        val hidden = listOf(add("Hidden", coverKey = cover), add("Hidden wish", ItemPlace.Cart))
        for (item in hidden) owner.sharing.setHidden(item, true)
        items = listOf(shown, public, add("Wish", ItemPlace.Cart, cover)) + hidden + long
    }

    /** @param text `null` deletes the notes */
    suspend fun setNotes(text: String?) {
        for ((index, item) in items.withIndex()) owner.library.setPrivateNotes(item, PrivateNotesRequest(text?.let { "$it $index" }))
    }
}

/** All parts of an answer, except the time. The token of the next page is encrypted with a new random number each time, so only its length counts. */
private fun HttpResponse<ByteArray>.parts(): List<Any> = listOf(
    statusCode(), headers().map().filterKeys { it != "date" },
    body().toString(Charsets.ISO_8859_1).replace(Regex("(?<=\"nextPage\":\")[^\"]+")) { "${it.value.length} characters" },
)

/** The pages of one visit. Each page has all its bytes and headers. */
fun RawBrowser.pagesOfVisit(friend: String): List<List<Any>> = buildList {
    var page: String? = null
    do {
        val answer = visitPage(friend, page)
        add(answer.parts())
        page = nextPage(answer)
    } while (page != null)
}

fun RawBrowser.visitPage(friend: String, page: String?): HttpResponse<ByteArray> =
    get("/api/v1/friends/$friend/library?wing=BOOKS${page?.let { "&page=" + URLEncoder.encode(it, Charsets.UTF_8) }.orEmpty()}")

fun nextPage(answer: HttpResponse<ByteArray>): String? {
    assertEquals(200, answer.statusCode(), answer.text)
    return Json.parseToJsonElement(answer.text).jsonObject["nextPage"]?.jsonPrimitive?.content?.takeIf { it != "null" }
}

/** The bytes and the headers of everything that a friend can ask about the owner: the address book, a visit, and the covers with their copies. */
fun RawBrowser.friendAnswers(friend: String, library: PrivateLibrary): List<List<Any>> {
    val pages = pagesOfVisit(friend)
    assertTrue(pages.size > 1, "${pages.size}")
    val version = Json.parseToJsonElement(visitPage(friend, null).text).jsonObject.getValue("version").jsonPrimitive.content
    val others = listOf("/api/v1/friends", "/api/v1/friends/$friend/library?wing=BOOKS&version=${URLEncoder.encode(version, Charsets.UTF_8)}") +
        library.items.take(5).flatMap { item -> listOf("small", "medium", "large").map { "/api/v1/friends/$friend/items/$item/cover?size=$it" } }
    val copies = library.items.take(5).map { post("/api/v1/friends/$friend/items/$it/cover/copy", "").parts() }
    return pages + others.map { get(it).parts() } + copies
}

/** The answer to the copy of a book, with a number for each random ID. */
suspend fun GatewayClient.copyText(friend: String, title: String): String {
    val item = assertNotNull(visits.visit(friend).library).items.single { it.record.title == title }
    val copy = assertIs<CopyResult.Added>(WishlistCopy(books, library, visits).copy(friend, item, library.getLibrary()))
    val ids = mutableListOf<String>()
    return Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}").replace(Json.encodeToString(AddItemResponse.serializer(), copy.response)) {
        if (it.value !in ids) ids += it.value
        "id ${ids.indexOf(it.value)}"
    }
}

/** Private notes never leave the account of the owner on one instance. `TwoInstancesTest` has the same check for a friend on another instance. */
class PrivateNotesTest {
    /** The administrator is not the owner. Bob and Cat are friends of the owner, and Dan is a stranger. */
    private fun test(block: suspend RealStack.(owner: GatewayClient, others: Map<String, GatewayClient>) -> Unit) = stackTest { administrator ->
        val owner = client().also { it.register("olga") }
        owner.confirmWhatFriendsSee()
        val others = mapOf("ann" to administrator) + listOf("bob", "cat", "dan").associateWith { name -> client().also { it.register(name) } }
        for (name in listOf("bob", "cat")) {
            others.getValue(name).friends.sendRequest("olga")
            owner.friends.acceptLetter(owner.friends.getFriends().letters.single().id)
        }
        block(owner, others)
    }

    private suspend fun GatewayClient.friend() = friends.getFriends().friends.single().id

    @Test
    fun aFriendGetsTheSameBytesWithPrivateNotes() = test { owner, others ->
        val library = PrivateLibrary(owner).also { it.fill() }
        val (bob, cat) = listOf("bob", "cat").map(others::getValue)
        val friend = bob.friend()
        RawBrowser(this).use { browser ->
            browser.signIn("bob")
            val before = browser.friendAnswers(friend, library)
            val copies = listOf("Shown", "Wish").map { bob.copyText(friend, it) }

            // A visit goes on while the owner writes notes.
            val next = assertNotNull(nextPage(browser.visitPage(friend, null)))
            library.setNotes(PRIVATE_MARKER)
            val second = browser.visitPage(friend, next)
            assertEquals(200, second.statusCode(), second.text)
            assertContains(second.text, "\"Long 21\"")

            val after = browser.friendAnswers(friend, library)
            assertEquals(before.size, after.size)
            for ((index, answer) in before.withIndex()) assertEquals(answer, after[index], "$index")
            // Cat makes the first copies with notes, as Bob made them without notes.
            assertEquals(copies, listOf("Shown", "Wish").map { cat.copyText(cat.friend(), it) })
            for (copied in cat.library.getLibrary().items) assertEquals(null, copied.privateNotes)

            library.setNotes("$PRIVATE_MARKER 2")
            assertEquals(before, browser.friendAnswers(friend, library))
            // A change that a friend can see ends the visit.
            val old = assertNotNull(nextPage(browser.visitPage(friend, null)))
            owner.library.setOpinion(library.items.first(), OpinionRequest(18, "Too slow"))
            assertEquals(409, browser.visitPage(friend, old).statusCode())
        }
        assertEquals(VisitedOpinion(18, "Too slow"), bob.visits.visit(friend).library?.items?.first()?.opinion)
    }

    /** All routes that read something, for a friend, a stranger, the administrator, and nobody. */
    @Test
    fun noOtherAccountGetsThePrivateNotes() = test { owner, others ->
        val library = PrivateLibrary(owner).also { it.fill() }
        library.setNotes(PRIVATE_MARKER)
        val friend = others.getValue("bob").friend()
        val ownItems = owner.library.getLibrary().items
        assertEquals(library.items.size, ownItems.count { PRIVATE_MARKER in it.privateNotes.orEmpty() })
        val item = library.items.first()
        val paths = listOf(
            "/instance", "/me", "/library?wing=BOOKS", "/library/sharing", "/friends", "/friends/$friend/library?wing=BOOKS", "/friends/${owner.friends.getFriends().friends.first().id}/library?wing=BOOKS",
            "/friends/$friend/items/$item/cover", "/library/items/$item", "/library/items/$item/private-notes",
            "/books/search?query=$PRIVATE_MARKER", "/books/lookup?isbn=$FOX_ISBN", "/books/batch",
            "/admin/federation", "/admin/federation/accounts", "/admin/accounts",
        )
        for (name in others.keys + null) RawBrowser(this).use { browser ->
            if (name != null) browser.signIn(name)
            for (path in paths) {
                val answer = browser.get("/api/v1$path")
                assertFalse(PRIVATE_MARKER in "${answer.headers().map()} ${answer.text}", "$name: $path")
                if (name == "ann" && path in listOf("/admin/federation/accounts", "/admin/accounts")) {
                    assertEquals(200, answer.statusCode())
                    assertContains(answer.text, "olga")
                }
            }
            // The call returns the item only to its owner.
            val change = browser.put("/api/v1/library/items/$item/private-notes", """{"text":"Mine"}""")
            assertEquals(if (name == null) 401 else 404, change.statusCode())
            assertFalse(PRIVATE_MARKER in change.text)
        }
        assertEquals(ownItems, owner.library.getLibrary().items)

        // The notes are in one table, and they go away with the item.
        fun tables() = storedData().filterValues { rows -> rows.any { PRIVATE_MARKER in it } }.mapValues { it.value.size }
        assertEquals(mapOf("library.private_notes" to library.items.size), tables())
        owner.library.deleteItem(item)
        assertEquals(mapOf("library.private_notes" to library.items.size - 1), tables())

        // Each action of the administrator on the account of the owner. The last one deletes it with all its notes.
        val account = owner.auth.me().id
        RawBrowser(this).use { browser ->
            browser.signIn("ann")
            val answers = listOf(
                browser.put("/api/v1/admin/federation/accounts/$account", """{"enabled":false}"""),
                browser.post("/api/v1/admin/accounts/$account/password-link", ""),
                browser.delete("/api/v1/admin/accounts/$account/password-link"),
                browser.put("/api/v1/admin/accounts/$account/state", """{"state":"OFF"}"""),
                browser.put("/api/v1/admin/accounts/$account/state", """{"state":"ACTIVE"}"""),
                browser.put("/api/v1/admin/accounts/$account/state", """{"state":"OFF"}"""),
                browser.delete("/api/v1/admin/accounts/$account"),
            )
            for ((index, answer) in answers.withIndex()) {
                assertTrue(answer.statusCode() in 200..299, "$index: ${answer.statusCode()} ${answer.text}")
                assertFalse(PRIVATE_MARKER in "${answer.headers().map()} ${answer.text}", "$index")
            }
        }
        assertEquals(emptyMap(), tables())
    }
}
