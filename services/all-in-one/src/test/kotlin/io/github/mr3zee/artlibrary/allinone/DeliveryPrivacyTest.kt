package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.Delivery
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.LineResult
import io.github.mr3zee.artlibrary.api.library.SettledLine
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.library
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.uuid.Uuid

/** A part of each line and each title of the deliveries in these tests. */
const val DELIVERY_MARKER = "Canarydelivery"

/** A list of two books that waits for the owner. One line has a book, and the other one has none. */
private suspend fun GatewayClient.orderBooks(): Delivery {
    val id = library.createDelivery("${Uuid.random()}", listOf("$DELIVERY_MARKER 1", "$DELIVERY_MARKER 2")).deliveryId
    val (found, missing) = library.getLibrary().deliveries.single { it.id == id }.lines
    val record = books.createManual(ManualBookRequest("$DELIVERY_MARKER book")).id
    library.settleDelivery(
        id,
        listOf(
            SettledLine(found.id, result = LineResult(found.text, DeliveryLineState.FOUND, record)),
            SettledLine(missing.id, result = LineResult(missing.text, DeliveryLineState.NOT_FOUND)),
        ),
    )
    return library.getLibrary().deliveries.single { it.id == id }
}

/**
 * The owner orders books, puts the list off, and gives it up. The answers for this browser of a friend stay the same, byte for byte, and a visit from
 * before goes on.
 */
suspend fun RawBrowser.checkDelivery(owner: GatewayClient, friend: String, library: PrivateLibrary) {
    val before = friendAnswers(friend, library)
    val next = assertNotNull(nextPage(visitPage(friend, null)))
    val delivery = owner.orderBooks()
    assertEquals(200, visitPage(friend, next).statusCode())
    val during = friendAnswers(friend, library)
    assertEquals(before.size, during.size)
    for ((index, answer) in before.withIndex()) assertEquals(answer, during[index], "$index")
    val ids = delivery.lines.flatMap { listOfNotNull(it.id, it.recordId) } + delivery.id
    assertFalse(during.any { answer -> DELIVERY_MARKER in "$answer" || ids.any { it in "$answer" } })
    owner.library.postponeDelivery(delivery.id)
    owner.library.dropDeliveryLines(delivery.id, delivery.lines.map { it.id })
    assertEquals(before, friendAnswers(friend, library))
}

/** The lists of new books never leave the account of the owner. `TwoInstancesTest` has the same check for a friend on another instance. */
class DeliveryPrivacyTest {
    @Test
    fun onlyTheOwnerGetsTheDeliveries() = stackTest {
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
            browser.checkDelivery(owner, friend, library)
        }
        fun lines() = storedData().filterValues { rows -> rows.any { "$DELIVERY_MARKER 1" in it } }.keys
        assertEquals(emptySet(), lines())

        val delivery = owner.orderBooks()
        assertNotEquals(emptySet(), lines())
        val paths = listOf(
            "/instance", "/me", "/library?wing=BOOKS", "/library/deliveries", "/library/deliveries/${delivery.id}", "/library/sharing", "/friends",
            "/friends/$friend/library?wing=BOOKS", "/books/search?query=$DELIVERY_MARKER", "/admin/federation", "/admin/federation/accounts", "/admin/accounts",
        )
        for (name in listOf("ann", "bob", "dan", null)) RawBrowser(this).use { browser ->
            if (name != null) browser.signIn(name)
            for (path in paths) {
                val answer = browser.get("/api/v1$path")
                assertFalse(DELIVERY_MARKER in "${answer.headers().map()} ${answer.text}", "$name: $path")
            }
            // The ID of the owner's delivery gets the same answer as an ID that nobody has. That includes the administrator, who is "ann".
            val line = delivery.lines.first().id
            val bodies = mapOf(
                "stop" to "", "later" to "", "bring-back" to "", "finish" to "",
                "drop" to """{"lineIds":["$line"]}""",
                "take" to """{"lineIds":["$line"],"target":{"place":{"type":"CART"},"index":0}}""",
            )
            for ((action, body) in bodies) {
                fun answerFor(id: String) = browser.post("/api/v1/library/deliveries/$id/$action", body).let { it.statusCode() to it.text }
                val unknown = answerFor("${Uuid.random()}")
                assertEquals(if (name == null) 401 else 404, unknown.first, "$name: $action $unknown")
                assertEquals(unknown, answerFor(delivery.id), "$name: $action")
            }
        }
        assertEquals(listOf(delivery), owner.library.getLibrary().deliveries)
    }
}
