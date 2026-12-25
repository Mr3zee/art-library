package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.library
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.uuid.Uuid

/** A part of all reviews of the books in the crate in these tests. */
const val CRATE_MARKER = "Canarycrate"

private suspend fun GatewayClient.crateIds() = library.getLibrary().crate.map { it.item.id }

/** Writes a review and a private note with a marker, and puts the books into the crate. */
private suspend fun GatewayClient.putInCrate(items: List<String>) {
    for (item in items) {
        library.addRead(item, ReadRequest("2024", 32, "$CRATE_MARKER read"))
        library.setOpinion(item, OpinionRequest(17, "$CRATE_MARKER opinion"))
        library.setPrivateNotes(item, PrivateNotesRequest("$PRIVATE_MARKER $CRATE_MARKER"))
        library.putInCrate(item, crateIds())
    }
}

/**
 * Puts the first two books of [library] into the crate of [owner] and empties it. The answers for this browser of a friend must show the first step as a
 * removal, and the second step not at all.
 */
suspend fun RawBrowser.checkCrate(owner: GatewayClient, friend: String, library: PrivateLibrary) {
    val crated = library.items.take(2)
    val hidden = library.items[3]
    val open = assertNotNull(nextPage(visitPage(friend, null)))
    owner.putInCrate(crated)
    // The page of a visit from before.
    assertEquals(409, visitPage(friend, open).statusCode())

    val withCrate = friendAnswers(friend, library)
    assertFalse(withCrate.any { answer -> CRATE_MARKER in "$answer" || crated.any { it in "$answer" } })
    fun answersFor(item: String) = listOf(
        get("/api/v1/friends/$friend/items/$item/cover?size=small"), post("/api/v1/friends/$friend/items/$item/cover/copy", ""),
    ).map { it.statusCode() to it.text }
    val unknown = answersFor("${Uuid.random()}")
    assertEquals(listOf(404, 404), unknown.map { it.first })
    for (item in crated + hidden) assertEquals(unknown, answersFor(item))

    // The visit goes on while the books fall, and each byte stays the same.
    val next = assertNotNull(nextPage(visitPage(friend, null)))
    owner.library.emptyCrate(crated)
    val second = visitPage(friend, next)
    assertEquals(200, second.statusCode(), second.text)
    val after = friendAnswers(friend, library)
    assertEquals(withCrate.size, after.size)
    for ((index, answer) in withCrate.withIndex()) assertEquals(answer, after[index], "$index")
    for (item in crated) assertEquals(unknown, answersFor(item))
}

/** The books in the crate never leave the account of the owner on one instance. `TwoInstancesTest` has the same check for another instance. */
class CratePrivacyTest {
    @Test
    fun onlyTheOwnerGetsTheCrate() = stackTest {
        val owner = client().also { it.register("olga") }
        owner.confirmWhatFriendsSee()
        val bob = client().also { it.register("bob") }
        client().register("dan")
        bob.friends.sendRequest("olga")
        owner.friends.acceptLetter(owner.friends.getFriends().letters.single().id)
        val library = PrivateLibrary(owner).also { it.fill() }
        val friend = bob.friends.getFriends().friends.single().id
        RawBrowser(this).use { browser ->
            browser.signIn("bob")
            browser.checkCrate(owner, friend, library)
        }

        // The owner has the complete books, and nobody else gets a part of them.
        val crated = library.items.slice(2..3)
        owner.sharing.setHidden(crated[1], false)
        val shelf = owner.library.getLibrary().shelves.single().id
        for (item in crated) {
            owner.library.moveItem(item, ItemTarget(ItemPlace.OnShelf(shelf), 0))
        }
        owner.putInCrate(crated)
        val own = owner.library.getLibrary().crate.map { it.item }
        assertEquals(crated, own.map(LibraryItem::id))
        for (item in own) {
            assertEquals(listOf("$CRATE_MARKER read", "$CRATE_MARKER opinion"), listOf(item.reads.single().review, item.opinion?.review))
            assertContains(item.privateNotes.orEmpty(), PRIVATE_MARKER)
        }
        val item = crated.first()
        val paths = listOf(
            "/instance", "/me", "/library?wing=BOOKS", "/library/crate", "/library/sharing", "/friends", "/friends/$friend/library?wing=BOOKS", "/friends/$friend/items/$item/cover",
            "/library/items/$item", "/books/search?query=$CRATE_MARKER", "/admin/federation", "/admin/federation/accounts", "/admin/accounts",
        )
        for (name in listOf("ann", "bob", "dan", null)) RawBrowser(this).use { browser ->
            if (name != null) browser.signIn(name)
            for (path in paths) {
                val answer = browser.get("/api/v1$path")
                assertFalse(CRATE_MARKER in "${answer.headers().map()} ${answer.text}", "$name: $path")
            }
            val empty = browser.post("/api/v1/library/crate/empty", """{"itemIds":["$item"]}""")
            assertEquals(if (name == null) 401 else 409, empty.statusCode())
            assertFalse(CRATE_MARKER in empty.text)
        }
        assertEquals(crated, owner.crateIds())

        fun tables() = storedData().filterValues { rows -> rows.any { CRATE_MARKER in it } }.keys
        assertNotEquals(emptySet(), tables())
        owner.library.emptyCrate(crated)
        assertEquals(emptySet(), tables())
    }
}
