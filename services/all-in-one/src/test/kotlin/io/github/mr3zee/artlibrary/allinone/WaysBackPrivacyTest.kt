package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.uuid.Uuid

/** A part of the names of the removed shelf and the cut status in these tests. */
const val KEPT_MARKER = "Canarykept"

private suspend fun GatewayClient.oldShelfIds() = library.getLibrary().oldShelves.map { it.id }
private suspend fun GatewayClient.cutStatusIds() = library.getLibrary().cutStatuses.map { it.id }

/** Gives the first two books of [library] an own status, puts them on an own shelf, and removes the status and the shelf. */
private suspend fun GatewayClient.removeShelfAndStatus(library: PrivateLibrary) {
    val first = this.library.getLibrary().shelves.first().id
    val books = library.items.take(2)
    val shelf = this.library.createShelf("$KEPT_MARKER shelf", Int.MAX_VALUE).shelfId
    val status = this.library.createCustomStatus(CustomStatusRequest("$KEPT_MARKER status", "#336699")).statusId
    for (item in books) {
        this.library.moveItem(item, ItemTarget(ItemPlace.OnShelf(shelf), Int.MAX_VALUE))
        this.library.setStatus(item, StatusRef.Custom(status))
    }
    this.library.deleteShelf(shelf, first, oldShelfIds())
    this.library.deleteCustomStatus(status, BuiltInStatus.FINISHED, cutStatusIds())
}

private fun Library.kept() = oldShelves.map { it.name } + cutStatuses.map { it.name }

/**
 * The owner removes a shelf and a status with books. The answers for this browser of a friend have no trace of the label and the cut ribbon, and they
 * stay the same, byte for byte, when the owner throws both away.
 */
suspend fun RawBrowser.checkWaysBack(owner: GatewayClient, friend: String, library: PrivateLibrary) {
    owner.removeShelfAndStatus(library)
    val kept = owner.library.getLibrary()
    assertEquals(listOf("$KEPT_MARKER shelf", "$KEPT_MARKER status"), kept.kept())
    val ids = kept.oldShelves.map { it.id } + kept.cutStatuses.map { it.id }

    val before = friendAnswers(friend, library)
    assertFalse(before.any { answer -> KEPT_MARKER in "$answer" || ids.any { it in "$answer" } })
    // The visit goes on while the owner throws both away.
    val next = assertNotNull(nextPage(visitPage(friend, null)))
    owner.library.deleteOldShelf(ids[0], owner.oldShelfIds())
    owner.library.deleteCutStatus(ids[1], owner.cutStatusIds())
    assertEquals(200, visitPage(friend, next).statusCode())
    val after = friendAnswers(friend, library)
    assertEquals(before.size, after.size)
    for ((index, answer) in before.withIndex()) assertEquals(answer, after[index], "$index")
}

/** Old labels, cut statuses, and the order by hand never leave the account of the owner. `TwoInstancesTest` has the same check for another instance. */
class WaysBackPrivacyTest {
    @Test
    fun onlyTheOwnerGetsOldLabelsAndCutStatuses() = stackTest {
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
            browser.checkWaysBack(owner, friend, library)
        }
        fun tables() = storedData().filterValues { rows -> rows.any { KEPT_MARKER in it } }.keys
        assertEquals(emptySet(), tables())

        owner.removeShelfAndStatus(library)
        assertNotEquals(emptySet(), tables())
        val oldShelf = owner.oldShelfIds().single()
        val cutStatus = owner.cutStatusIds().single()
        val paths = listOf(
            "/instance", "/me", "/library?wing=BOOKS", "/library/crate", "/library/sharing", "/friends", "/friends/$friend/library?wing=BOOKS", "/library/old-shelves/$oldShelf",
            "/library/cut-statuses/$cutStatus", "/books/search?query=$KEPT_MARKER", "/admin/federation", "/admin/federation/accounts", "/admin/accounts",
        )
        for (name in listOf("ann", "bob", "dan", null)) RawBrowser(this).use { browser ->
            if (name != null) browser.signIn(name)
            for (path in paths) {
                val answer = browser.get("/api/v1$path")
                assertFalse(KEPT_MARKER in "${answer.headers().map()} ${answer.text}", "$name: $path")
            }
            // The ID of the owner's label gets the same answer as an ID that nobody has.
            for ((kind, id, field) in listOf(Triple("old-shelves", oldShelf, "expectedOldShelfIds"), Triple("cut-statuses", cutStatus, "expectedCutStatusIds"))) {
                for (action in listOf("restore", "discard")) {
                    fun answerFor(id: String) =
                        browser.post("/api/v1/library/$kind/$id/$action", """{"$field":[]}""").let { it.statusCode() to it.text }
                    val unknown = answerFor("${Uuid.random()}")
                    assertTrue(unknown.first in if (name == null) 401..401 else 404..409, "$name: $unknown")
                    assertEquals(unknown, answerFor(id), "$name: $kind $action")
                }
            }
        }
        assertEquals(listOf("$KEPT_MARKER shelf", "$KEPT_MARKER status"), owner.library.getLibrary().kept())
    }

    /** The duster remembers the order by hand. A friend sees only the order that the shelf has now. */
    @Test
    fun aFriendGetsOnlyTheOrderOfNow() = stackTest {
        val owner = client().also { it.register("olga") }
        owner.confirmWhatFriendsSee()
        val bob = client().also { it.register("bob") }
        bob.friends.sendRequest("olga")
        owner.friends.acceptLetter(owner.friends.getFriends().letters.single().id)
        val library = PrivateLibrary(owner).also { it.fill() }
        val friend = bob.friends.getFriends().friends.single().id
        val shelf = owner.library.getLibrary().shelves.first()
        owner.library.reorderShelf(shelf.id, shelf.itemIds.reversed())
        assertEquals(shelf.itemIds, owner.library.getLibrary().shelves.first().handOrder)
        RawBrowser(this).use { browser ->
            browser.signIn("bob")
            val answers = browser.friendAnswers(friend, library)
            assertFalse(answers.any { "handOrder" in "$it" })
            val visible = assertNotNull(bob.visits.visit(friend).library).items.map { it.id }
            val shown = shelf.itemIds.reversed().filter { it in visible }
            assertEquals(shown, visible.filter { it in shelf.itemIds })
        }
    }
}
