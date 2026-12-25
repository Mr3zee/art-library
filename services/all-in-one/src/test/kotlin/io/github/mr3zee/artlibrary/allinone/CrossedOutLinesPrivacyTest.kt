package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.deleteItem
import io.github.mr3zee.artlibrary.client.library
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** A part of all crossed-out texts in these tests. */
const val LINE_MARKER = "Canaryline"

private suspend fun GatewayClient.linesOf(item: String): List<CrossedOutLine> = library.getLibrary().items.single { it.id == item }.crossedOut

/** Writes a read, an opinion, and private notes with a marker, and crosses them out. */
private suspend fun GatewayClient.crossOutTexts(item: String, whileVisible: () -> Unit = {}) {
    val read = library.addRead(item, ReadRequest("2023", 8, "$LINE_MARKER read")).readId
    library.setOpinion(item, OpinionRequest(17, "$LINE_MARKER opinion"))
    library.setPrivateNotes(item, PrivateNotesRequest("$LINE_MARKER notes"))
    whileVisible()
    library.crossOutRead(read)
    library.setOpinion(item, OpinionRequest())
    library.setPrivateNotes(item, PrivateNotesRequest(null))
}

/**
 * Crosses out the texts of the first book of [library] and rubs them out. The answers for this browser of a friend must show the first step as a delete,
 * and the second step not at all (P-125).
 */
suspend fun RawBrowser.checkCrossedOutLines(owner: GatewayClient, friend: String, library: PrivateLibrary) {
    val item = library.items.first()
    owner.crossOutTexts(item) { assertTrue(pagesOfVisit(friend).any { LINE_MARKER in "$it" }) }

    val crossedOut = friendAnswers(friend, library)
    assertFalse(crossedOut.any { LINE_MARKER in "$it" })
    // The visit goes on while the owner rubs the lines out, and each byte stays the same.
    val next = assertNotNull(nextPage(visitPage(friend, null)))
    val lines = owner.linesOf(item).filter { LINE_MARKER in it.text.orEmpty() }
    assertEquals(3, lines.size)
    for (line in lines) owner.library.rubOutLine(line.id)
    val second = visitPage(friend, next)
    assertEquals(200, second.statusCode(), second.text)
    val after = friendAnswers(friend, library)
    assertEquals(crossedOut.size, after.size)
    for ((index, answer) in crossedOut.withIndex()) assertEquals(answer, after[index], "$index")
}

/** The crossed-out lines never leave the account of the owner on one instance. `TwoInstancesTest` has the same check for another instance. */
class CrossedOutLinesPrivacyTest {
    @Test
    fun onlyTheOwnerGetsTheCrossedOutLines() = stackTest {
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
            browser.checkCrossedOutLines(owner, friend, library)
        }

        val item = library.items.first()
        owner.crossOutTexts(item)
        val own = owner.linesOf(item)
        assertEquals(3, own.count { LINE_MARKER in it.text.orEmpty() })
        val line = own.first().id
        val paths = listOf(
            "/instance", "/me", "/library?wing=BOOKS", "/library/sharing", "/friends", "/friends/$friend/library?wing=BOOKS", "/library/items/$item", "/library/crossed-out/$line",
            "/books/search?query=$LINE_MARKER", "/admin/federation", "/admin/federation/accounts", "/admin/accounts",
        )
        for (name in listOf("ann", "bob", "dan", null)) RawBrowser(this).use { browser ->
            if (name != null) browser.signIn(name)
            for (path in paths) {
                val answer = browser.get("/api/v1$path")
                assertFalse(LINE_MARKER in "${answer.headers().map()} ${answer.text}", "$name: $path")
            }
            for (answer in listOf(browser.post("/api/v1/library/crossed-out/$line/restore", ""), browser.delete("/api/v1/library/crossed-out/$line"))) {
                assertEquals(if (name == null) 401 else 404, answer.statusCode())
                assertFalse(LINE_MARKER in answer.text)
            }
        }
        assertEquals(own, owner.linesOf(item))

        // The lines are in one table, and they go away with the book.
        fun tables() = storedData().filterValues { rows -> rows.any { LINE_MARKER in it } }.keys
        assertEquals(setOf("library.crossed_out_line"), tables())
        owner.library.deleteItem(item)
        assertEquals(emptySet(), tables())
    }
}
