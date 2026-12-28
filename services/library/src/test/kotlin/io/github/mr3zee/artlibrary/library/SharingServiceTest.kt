package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.BookFormat
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.Opinion
import io.github.mr3zee.artlibrary.library.v1.SharingSwitches
import io.github.mr3zee.artlibrary.library.v1.UpdateProfileRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import java.io.File
import java.sql.SQLException
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds
import kotlin.uuid.Uuid
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.grpc.GrpcStatusCode
import org.junit.jupiter.api.AfterAll

/** The rules of `VisitApiSuite` that the service decides, and the rules that only the service has. */
class SharingServiceTest {
    companion object {
        private val server = TestServer()
        private val accounts = AtomicInteger()

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    private lateinit var account: String
    private lateinit var calls: AccountCalls
    private lateinit var sharing: SharingCalls
    private lateinit var shelf: String

    private suspend fun newAccount(): String = server.register("friend${accounts.incrementAndGet()}").account.id

    private fun test(block: suspend () -> Unit) = runBlocking {
        account = newAccount()
        calls = AccountCalls(server.library, account)
        sharing = SharingCalls(server.sharing, account)
        sharing.confirm()
        shelf = calls.get().shelves.single().id
        block()
        checkFilter()
    }

    private suspend fun checkFilter() {
        assertEquals(calls.get().visible("Name", sharing.settings().switches), room())
    }

    private suspend fun room(): SharedLibrary = sharing.visit().library

    private suspend fun add(ratingQuarters: Int? = 29, review: String? = null): String =
        calls.addItem(shelf(shelf), Int.MAX_VALUE).itemId.also { calls.addRead(it, content("2024-05", ratingQuarters, review)) }

    private suspend fun wish(): String = calls.addItem(CART, Int.MAX_VALUE).itemId

    private suspend fun rename(name: String) {
        server.accounts.updateProfile(UpdateProfileRequest {
            accountId = account
            displayName = name
        })
    }

    private suspend fun notFound(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.NOT_FOUND, call)

    // The visible library.

    @Test
    fun showsTheRoom() = test {
        val first = add(review = "Good")
        val second = add(ratingQuarters = null)
        val wish = wish()
        calls.createShelf("Empty", 0)
        val room = room()
        assertEquals("Name", room.ownerDisplayName)
        assertEquals(listOf("Empty" to emptyList(), "My books" to listOf(first, second)), room.shelves.map { it.name to it.itemIds })
        assertEquals(listOf(wish), room.cart?.itemIds)
        assertEquals(listOf(first, second, wish), room.items.map { it.id })
        assertEquals(listOf(true, true, false), room.items.map { it.presence.hasStatus })
        assertFalse(room.items[1].reads.single().presence.hasRatingQuarters)
        assertFalse(room.items[1].reads.single().presence.hasReview)
    }

    @Test
    fun showsOnlyTheStatusesOfVisibleItems() = test {
        val item = add()
        val other = add()
        val old = calls.createStatus("Old", "#111111").statusId
        calls.createStatus("Unused", "#222222")
        val new = calls.createStatus("New", "#333333").statusId
        calls.setStatus(item, custom(new))
        calls.setStatus(other, custom(old))
        assertEquals(listOf("Old", "New"), room().customStatuses.map { it.name })
        sharing.setHidden(other)
        assertEquals(listOf("New"), room().customStatuses.map { it.name })
    }

    @Test
    fun hiddenItemsLeaveNoTrace() = test {
        val items = List(4) { add(review = "Review $it") }
        val wishes = List(2) { wish() }
        val secret = calls.createShelf("Secret", 1).shelfId
        calls.moveItem(items[3], shelf(secret), 0)
        val hidden = listOf(items[1], items[3], wishes[0])
        for (id in hidden) sharing.setHidden(id)

        val withHidden = sharing.visit()
        assertEquals(listOf(listOf(items[0], items[2]), emptyList()), withHidden.library.shelves.map { it.itemIds })
        assertEquals(listOf(wishes[1]), withHidden.library.cart?.itemIds)

        for (id in hidden) calls.deleteItem(id)
        val afterDelete = sharing.visit()
        assertEquals(afterDelete.library.itemBytes, withHidden.library.itemBytes)
        assertEquals(afterDelete.outline.outline, withHidden.outline.outline)
        assertEquals(afterDelete.version, withHidden.version)
    }

    // The trays of the wishlist (P-243). A friend sees the same gaps as the owner. A gap never tells whether the owner took a book away, or hides it.

    private suspend fun wishOn(tray: Int): String = calls.addItem(CART, Int.MAX_VALUE, tray = tray(tray)).itemId

    /** All that a friend gets about the trays: each visible book with its tray. */
    private suspend fun visibleTrays(): List<Pair<String, Int>> = room().run {
        val trays = items.associate { it.id to it.tray }
        cart!!.itemIds.map { it to trays.getValue(it) }
    }

    @Test
    fun aFriendSeesEachBookOnTheTrayOfTheOwner() = test {
        val book = add()
        val (first, second, third) = listOf(wishOn(0), wishOn(0), wishOn(1))
        assertEquals(listOf(first to 0, second to 0, third to 1), visibleTrays())
        // The other books stay on their trays, so there is a gap.
        calls.moveItem(second, shelf(shelf), 0)
        assertEquals(listOf(first to 0, third to 1), visibleTrays())
        assertFalse(room().items.single { it.id == book }.presence.hasTray)
    }

    /** One room has a hidden book, and the owner of the other room took the same book away. The two answers are equal, byte for byte. */
    @Test
    fun aGapOfAHiddenBookIsTheGapOfABookThatWasTakenAway() = test {
        for (trays in listOf(
            "between two books of one tray" to listOf(0, 0, 0),
            "alone on a tray between two others" to listOf(0, 1, 2),
            "the last one of its tray" to listOf(0, 0, 1),
        )) {
            val (before, secret, after) = trays.second.map { wishOn(it) }
            sharing.setHidden(secret)
            val hidden = sharing.visit()
            assertEquals(listOf(before to trays.second[0], after to trays.second[2]), visibleTrays(), trays.first)

            calls.removeItem(secret)
            val takenAway = sharing.visit()
            assertEquals(takenAway.outline.outline, hidden.outline.outline, trays.first)
            assertEquals(takenAway.library.itemBytes, hidden.library.itemBytes, trays.first)
            assertEquals(takenAway.version, hidden.version, trays.first)
            for (id in listOf(before, after)) calls.removeItem(id)
        }
    }

    /** A book on the last tray leaves no gap for a friend, so nothing shows that there is one more tray. */
    @Test
    fun aHiddenBookOnTheLastTrayLeavesNoTrace() = test {
        val first = wishOn(0)
        val without = sharing.visit()
        val secret = wishOn(1)
        sharing.setHidden(secret)
        val withHidden = sharing.visit()
        assertEquals(listOf(first to 0), visibleTrays())
        assertEquals(without.outline.outline, withHidden.outline.outline)
        assertEquals(without.library.itemBytes, withHidden.library.itemBytes)
        assertEquals(without.version, withHidden.version)
    }

    @Test
    fun withoutTheWishlistNoTrayIsInTheAnswer() = test {
        add()
        wishOn(0)
        sharing.setSwitches(switches(wishlist = false))
        assertTrue(room().items.none { it.presence.hasTray })
    }

    @Test
    fun allBooksHiddenLookLikeEmptyShelves() = test {
        val shelves = listOf(shelf) + List(3) { calls.createShelf("Shelf $it", it + 1).shelfId }
        val status = calls.createStatus("Lent", "#aabbcc").statusId
        val items = shelves.flatMap { id -> List(3) { calls.addItem(shelf(id), 0).itemId } } + wish()
        for (item in items.dropLast(1)) {
            calls.setStatus(item, custom(status))
            calls.addRead(item, content("2020", ratingQuarters = 20, review = "Good"))
        }
        for (item in items) sharing.setHidden(item)

        val withHidden = sharing.visit()
        assertEquals(shelves, withHidden.library.shelves.map { it.id })
        assertTrue(withHidden.library.shelves.all { it.itemIds.isEmpty() })
        assertTrue(withHidden.library.cart != null)
        assertEquals(0, withHidden.library.items.size + withHidden.library.customStatuses.size)
        assertEquals(0, sharing.settings().reviewCount)

        for (item in items) calls.deleteItem(item)
        val afterDelete = sharing.visit()
        assertEquals(afterDelete.library.itemBytes, withHidden.library.itemBytes)
        assertEquals(afterDelete.outline.outline, withHidden.outline.outline)
        assertEquals(afterDelete.version, withHidden.version)
    }

    @Test
    fun cartThatIsOffIsNotAnEmptyCart() = test {
        val wish = wish()
        sharing.setHidden(wish)
        val hidden = room()
        assertTrue(hidden.cart != null)
        assertEquals(emptyList(), hidden.cart.itemIds)
        calls.removeItem(wish)
        assertEquals(hidden, room())

        sharing.setSwitches(switches(wishlist = false))
        assertFalse(room().cart != null)
    }

    @Test
    fun eachSwitchRemovesItsData() = test {
        val item = add(review = "Good")
        calls.addRead(item, content("2025", ratingQuarters = 36))
        val wish = wish()
        suspend fun reads(switches: SharingSwitches): List<List<Any?>> {
            sharing.setSwitches(switches)
            checkFilter()
            return room().items.first().reads.map {
                listOf(
                    if (it.presence.hasDate) it.date else null,
                    if (it.presence.hasRatingQuarters) it.ratingQuarters else null,
                    if (it.presence.hasReview) it.review else null,
                )
            }
        }
        assertEquals(listOf(listOf("2025", null, null), listOf("2024-05", null, "Good")), reads(switches(ratings = false)))
        assertEquals(listOf(listOf("2025", 36, null), listOf("2024-05", 29, null)), reads(switches(reviews = false)))
        // The reads keep their order.
        assertEquals(listOf(listOf(null, 36, null), listOf(null, 29, "Good")), reads(switches(dates = false)))
        // The number of reads stays visible.
        val none = switches(ratings = false, dates = false, reviews = false, wishlist = false)
        assertEquals(List(2) { listOf(null, null, null) }, reads(none))
        assertEquals(listOf(item), room().items.map { it.id })
        assertEquals("Name", room().ownerDisplayName)
        sharing.setSwitches(switches())
        assertEquals(listOf(wish), room().cart?.itemIds)
    }

    @Test
    fun eachSwitchRemovesItsPartOfAnOpinion() = test {
        val item = calls.addItem(shelf(shelf), 0).itemId
        calls.setOpinion(item, opinion(16, "Too slow"))
        suspend fun shown(ratings: Boolean, reviews: Boolean, dates: Boolean = true): Opinion? {
            sharing.setSwitches(switches(ratings = ratings, reviews = reviews, dates = dates))
            checkFilter()
            val shown = room().items.single()
            return if (shown.presence.hasOpinion) shown.opinion.run {
                opinion(ratingQuarters.takeIf { presence.hasRatingQuarters }, review.takeIf { presence.hasReview })
            } else null
        }
        for (dates in listOf(true, false)) {
            assertEquals(opinion(16, "Too slow"), shown(ratings = true, reviews = true, dates))
            assertEquals(opinion(review = "Too slow"), shown(ratings = false, reviews = true, dates))
            assertEquals(opinion(16), shown(ratings = true, reviews = false, dates))
            assertEquals(null, shown(ratings = false, reviews = false, dates))
        }
        // No visible value is left.
        calls.setOpinion(item, opinion(16))
        assertEquals(null, shown(ratings = false, reviews = true))
        calls.setOpinion(item, opinion(review = "Too slow"))
        assertEquals(null, shown(ratings = true, reviews = false))
    }

    /** The bytes and the version for a friend are the same with a hidden opinion and without one. */
    @Test
    fun onlyAVisibleOpinionChangesTheVersion() = test {
        val item = calls.addItem(shelf(shelf), 0).itemId
        calls.setStatus(item, builtIn(BuiltInStatus.DROPPED))
        val opinions = listOf(null, opinion(16), opinion(17), opinion(16, "Slow"), opinion(16, "Long"), opinion(review = "Slow"))
        suspend fun visits() = opinions.map { value ->
            calls.setOpinion(item, value)
            checkFilter()
            val visit = sharing.visit()
            visit.version to visit.library.itemBytes.toList()
        }
        suspend fun count(switches: SharingSwitches): Int {
            sharing.setSwitches(switches)
            val visits = visits()
            assertEquals(visits.distinct().size, visits.map { it.first }.distinct().size)
            return visits.distinct().size
        }
        assertEquals(6, count(switches()))
        // No opinion, 4, and 4.25.
        assertEquals(3, count(switches(reviews = false)))
        // No opinion and two texts.
        assertEquals(3, count(switches(ratings = false)))
        assertEquals(1, count(switches(ratings = false, reviews = false)))
        // An opinion isn't a read with the same values.
        sharing.setSwitches(switches())
        calls.setOpinion(item, null)
        calls.addRead(item, content(null, 16))
        assertFalse(sharing.visit().version == visits()[1].first)
    }

    @Test
    fun countsTheReviewsOfOpinions() = test {
        val item = add(review = "Good")
        suspend fun count() = sharing.settings().reviewCount
        calls.setOpinion(item, opinion(16))
        assertEquals(1, count())
        calls.setOpinion(item, opinion(review = "Slow"))
        assertEquals(2, count())
        assertEquals(2, sharing.setSwitches(switches(reviews = false)).reviewCount)
        sharing.setHidden(item)
        assertEquals(0, count())
    }

    @Test
    fun aQuarterChangesTheVersionOnlyWhenTheRatingsAreOn() = test {
        val item = calls.addItem(shelf(shelf), 0).itemId
        val read = calls.addRead(item, content("2025", ratingQuarters = 32)).experienceId
        suspend fun versions() = listOf(32, 33, 34, 35).map { quarters ->
            calls.updateRead(read, content("2025", quarters))
            sharing.visit().version
        }.distinct().size
        assertEquals(4, versions())
        sharing.setSwitches(switches(ratings = false))
        assertEquals(1, versions())
    }

    /** The bytes for a friend don't show that a read has no date. */
    @Test
    fun aMissingDateIsTheSameAsAHiddenDate() = test {
        val item = add(review = "Good")
        val read = calls.addRead(item, content("2025", ratingQuarters = 32)).experienceId
        suspend fun visits() = listOf("2025", "2026-01", null).map { date ->
            calls.updateRead(read, content(date, 32))
            checkFilter()
            val visit = sharing.visit()
            visit.version to visit.library.itemBytes.toList()
        }
        assertEquals(3, visits().map { it.first }.distinct().size)
        assertEquals(3, visits().map { it.second }.distinct().size)

        sharing.setSwitches(switches(dates = false))
        // The order of the reads stays visible, so this read has to be alone.
        calls.crossOutRead(calls.get().items.single().experiences.last { it.id != read }.id)
        assertEquals(1, visits().distinct().size)
    }

    @Test
    fun showsTheNewDisplayName() = test {
        val version = sharing.visit().version
        rename("Ann")
        assertEquals("Ann", room().ownerDisplayName)
        assertNotEquals(version, sharing.visit().version)
        rename("Name")
        assertEquals(version, sharing.visit().version)
    }

    /** The caller can be in the middle of the library when the owner moves a hidden book. */
    @Test
    fun itemsContinueAfterAnyItem() = test {
        val second = calls.createShelf("Second", 1).shelfId
        val items = List(4) { add(review = "Review $it") }
        repeat(2) { wish() }
        calls.moveItem(items[3], shelf(second), 0)
        val hidden = add()
        sharing.setHidden(hidden)
        repeat(3) { round ->
            val all = sharing.visit().library.items
            assertEquals(all, sharing.items().items)
            for ((index, item) in all.withIndex()) assertEquals(all.drop(index + 1), sharing.items(item.id).items, "$round, $index")
            calls.moveItem(hidden, shelf(if (round == 0) shelf else second), 0)
        }
        // Reads that the caller doesn't have yet.
        calls.addRead(items[0], content("2025", ratingQuarters = 4))
        val all = sharing.items().items
        val part = sharing.items(all[0].id, reads = 1)
        assertEquals(all[0].reads.drop(1), part.continuedReads)
        assertEquals(all.drop(1), part.items)

        for (id in listOf(hidden, Uuid.random().toString(), "x")) {
            val answer = sharing.items(id)
            assertTrue(answer.unknownItem, id)
            assertEquals(0, answer.items.size)
            assertEquals(sharing.counter(), answer.sharingCounter)
        }
    }

    // The private notes.

    /** The notes are on each kind of item. All 32 combinations of the switches give the same bytes as without notes. */
    @Test
    fun privateNotesLeaveNoTrace() = test {
        val items = listOf(add(review = "Good"), calls.addItem(shelf(shelf), 0).itemId, wish(), add(), wish())
        calls.setOpinion(items[1], opinion(16, "Slow"))
        for (hidden in items.takeLast(2)) sharing.setHidden(hidden)
        suspend fun answers() = ALL_SWITCHES.map { sharing.setSwitches(it); sharing.answers() }

        val without = answers()
        assertEquals(ALL_SWITCHES.size, without.distinct().size)
        val marker = "Canarynotes"
        for ((index, item) in items.withIndex()) calls.setPrivateNotes(item, "$marker $index ${"ж".repeat(1_000)}")
        assertEquals(items.size, calls.get().items.count { marker in it.privateNotes })
        val with = answers()
        assertEquals(without, with)
        val bytes = marker.encodeToByteArray().toHexString()
        assertFalse(with.flatten().any { bytes in it.toByteArray().toHexString() })
        // The owner gets the notes also from the call that hides an item.
        assertTrue(marker in sharing.setHidden(items[0]).items.single().privateNotes)
    }

    /** `federation` sees no change at all, so a friend can't find one by the limit or the time of the comparisons. Only the owner gets a new revision. */
    @Test
    fun privateNotesKeepTheCounter() = test {
        val items = List(3) { add(review = "Review $it") }
        val before = sharing.outline()
        val rest = sharing.items(items[0])
        for (text in listOf("First", "First", "Second", null, null)) {
            val revision = calls.get().revision
            assertEquals(revision + 1, calls.setPrivateNotes(items[1], text).revision)
            val now = sharing.outline()
            assertEquals(before.sharingCounter, now.sharingCounter)
            assertEquals(before.sharingCounter, sharing.counter())
            assertEquals(before.version, now.version)
            assertEquals(before.outline, now.outline)
            val part = sharing.items(items[0])
            assertEquals(now.sharingCounter, part.sharingCounter)
            assertEquals(rest.items, part.items)
        }
        // A visible change has another version.
        calls.setFormat(items[1], BookFormat.PAPER)
        assertNotEquals(before.version, sharing.outline().version)
    }

    /**
     * A query for friends can't return what the package doesn't know. `Item` and `Libraries` have the notes and the crossed-out lines too (P-125), so the
     * package can use only three small types of `library.collection`.
     */
    @Test
    fun filterForFriendsDoesNotKnowWhatOnlyTheOwnerSees() {
        val directory = File("src/main/kotlin/io/github/mr3zee/artlibrary/library/sharing")
        val sources = directory.walk().filter { it.extension == "kt" }.associate { it.name to it.readText() }
        assertTrue("VisibleItems.kt" in sources, "$sources")
        for ((name, text) in sources) {
            assertFalse(Regex("private_?notes|crossed_?out", RegexOption.IGNORE_CASE) in text, name)
            assertFalse(Regex("OldShelf|CutStatus|handPosition|addedAt|cratedFrom") in text, name)
            // Only the poses need the stacks. No answer has the ID of one.
            if (name !in setOf("VisiblePoses.kt", "VisibleItems.kt")) assertFalse("stackId" in text, name)
            // A query with all columns can return each of them.
            assertFalse(Regex("(ItemTable|ExperienceTable|HoldingTable|SeasonProgressTable|[iI]temsOnShelves)\\s*\\.selectAll") in text, name)
            val imports = text.lines().filter { it.startsWith("import ") }.map { it.removePrefix("import ") }
            assertFalse(imports.any { "*" in it || " as " in it }, name)
            val prefix = "io.github.mr3zee.artlibrary.library.collection."
            val ofCollection = imports.filter { it.startsWith(prefix) }.map { it.removePrefix(prefix) }
            assertEquals(emptyList(), ofCollection - setOf("AccountWings", "CustomStatus", "WingState"), name)
        }
    }

    // The version and the counter.

    @Test
    fun versionIgnoresInvisibleChanges() = test {
        val book = add()
        val other = add()
        sharing.setHidden(book)
        val before = sharing.visit()
        assertEquals(16, before.version.size)

        calls.addRead(book, content("2025", ratingQuarters = 4, review = "No"))
        calls.setOpinion(book, opinion(4, "No"))
        calls.moveItem(book, shelf(shelf), 1)
        calls.moveItem(book, shelf(shelf), 0)
        calls.setStatus(book, custom(calls.createStatus("Lent", "#aabbcc").statusId))
        sharing.setHidden(add())
        sharing.setHidden(book)
        // No review exists.
        sharing.setSwitches(switches(reviews = false))
        val after = sharing.visit()
        assertEquals(before.version, after.version)
        assertEquals(before.library, after.library)
        assertTrue(after.sharingCounter > before.sharingCounter)

        calls.setStatus(other, builtIn(BuiltInStatus.DROPPED))
        assertNotEquals(before.version, sharing.visit().version)
    }

    @Test
    fun counterIncreasesWithEachChangeOfTheSharedPart() = test {
        var counter = sharing.counter()
        // 0 is the answer for a wing that friends don't see.
        assertTrue(counter > 0)
        suspend fun <T> raises(name: String, change: suspend () -> T): T = change().also {
            assertEquals(++counter, sharing.counter(), name)
        }
        val item = raises("addItem") { calls.addItem(shelf(shelf), 0) }.itemId
        val second = raises("createShelf") { calls.createShelf("Second", 1) }.shelfId
        val status = raises("createStatus") { calls.createStatus("Lent", "#aabbcc") }.statusId
        val read = raises("addRead") { calls.addRead(item, content("2020")) }.experienceId
        val copy = raises("addItem to the cart") { calls.addItem(CART, 0) }.itemId
        val changes = listOf<Pair<String, suspend () -> Unit>>(
            "moveItem" to { calls.moveItem(item, shelf(second), 0) },
            "reorderShelf" to { calls.reorderShelf(second, listOf(item)) },
            "addItem for an order" to { calls.addItem(shelf(second), 0) },
            "reorderShelf with a new order" to { calls.reorderShelf(second, calls.get().shelves.single { it.id == second }.itemIds.reversed()) },
            "restoreShelfOrder" to { calls.restoreOrder(second) },
            "setStatus" to { calls.setStatus(item, custom(status)) },
            "setFormat" to { calls.setFormat(item, null) },
            "updateRead" to { calls.updateRead(read, content("2021")) },
            "crossOutRead" to { calls.crossOutRead(read) },
            "renameShelf" to { calls.renameShelf(shelf, "First") },
            "moveShelf" to { calls.moveShelf(shelf, 1) },
            "updateStatus" to { calls.updateStatus(status, "Lent out", "#aabbcc") },
            "deleteStatus" to { calls.deleteStatus(status, BuiltInStatus.FINISHED) },
            "restoreStatus" to { calls.restoreStatus(calls.get().cutStatuses.statuses.single().id) },
            "deleteShelf" to { calls.deleteShelf(shelf) },
            "createShelf again" to { calls.createShelf("Third", 0) },
            "deleteShelf with books" to { calls.deleteShelf(second, calls.get().shelves.first().id) },
            "restoreShelf" to { calls.restoreShelf(calls.get().oldShelves.shelves.single().id) },
            "setHidden" to { sharing.setHidden(item) },
            "setHidden with the same value" to { sharing.setHidden(item) },
            "setSwitches" to { sharing.setSwitches(switches()) },
            "setWingShared with the same value" to { sharing.setShared(true) },
            "updateProfile" to { rename("Name") },
            "putInCrate and emptyCrate" to { calls.deleteItem(item) },
            "removeItem" to { calls.removeItem(copy) },
        )
        for ((name, change) in changes) raises(name, change)
        assertEquals(counter, sharing.visit().sharingCounter)

        notFound { sharing.setHidden("x") }
        notFound { calls.removeItem("x") }
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { rename("") }
        assertEquals(counter, sharing.counter())
    }

    /** A stream ends when the counter changed and the version is another one. So the end must not depend on hidden data. */
    @Test
    fun hiddenChangeDoesNotDecideTheEndOfStream() = test {
        val secret = add()
        sharing.setHidden(secret)
        suspend fun endsStream(change: suspend () -> Unit): Boolean {
            val before = sharing.visit()
            change()
            return sharing.counter() != before.sharingCounter && sharing.visit().version != before.version
        }
        // The visible book ends the stream, with and without the hidden change after it.
        assertTrue(endsStream { add() })
        assertTrue(endsStream { add(); sharing.setHidden(secret) })
        assertFalse(endsStream { sharing.setHidden(secret) })
        assertFalse(endsStream { calls.deleteItem(secret) })

        // Changes that take data away from the friends.
        val item = add()
        assertFalse(endsStream { calls.setPrivateNotes(item, "Text") })
        val read = calls.addRead(item, content("2020")).experienceId
        assertTrue(endsStream { calls.crossOutRead(read) })
        assertTrue(endsStream { calls.deleteItem(item) })
        sharing.setSwitches(switches(wishlist = false))
        val moved = calls.addItem(shelf(shelf), 0).itemId
        assertTrue(endsStream { calls.moveItem(moved, CART, 0) })
        assertTrue(endsStream { rename("Ann") })
        rename("Name")
    }

    // The owner.

    @Test
    fun hidesAndShowsItem() = test {
        val item = add()
        val client = ClientLibrary(calls.get())
        assertFalse(client.items.getValue(item).hidden)
        val hidden = client.with(sharing.setHidden(item))
        assertTrue(hidden.items.getValue(item).hidden)
        assertEquals(ClientLibrary(calls.get()), hidden)
        assertEquals(emptyList(), room().items)

        val shown = hidden.with(sharing.setHidden(item, false))
        assertEquals(client, shown.copy(revision = client.revision))
        assertEquals(ClientLibrary(calls.get()), shown)
        assertEquals(1, room().items.size)
    }

    @Test
    fun hiddenItemStaysHiddenInEachChange() = test {
        val item = wish()
        sharing.setHidden(item)
        val second = calls.createShelf("Second", 1).shelfId
        val status = calls.createStatus("Lent", "#aabbcc").statusId
        val read = suspend { calls.addRead(item, content("2020")) }
        val changes = listOf(
            calls.setFormat(item, null),
            calls.moveItem(item, shelf(shelf), 0),
            read().change,
            calls.updateRead(read().experienceId, content("2021")),
            calls.crossOutRead(read().experienceId),
            calls.setStatus(item, custom(status)),
            calls.deleteStatus(status, BuiltInStatus.FINISHED),
            calls.deleteShelf(shelf, second),
        )
        for (change in changes) assertTrue(change.items.single().hidden)
        assertEquals(emptyList(), room().items)
        shelf = second
    }

    @Test
    fun switchesStartOnAndUnreviewed() = test {
        account = newAccount()
        calls = AccountCalls(server.library, account)
        sharing = SharingCalls(server.sharing, account)
        shelf = calls.get().shelves.single().id
        val item = add(review = "Good")
        calls.addRead(item, content("2025", review = "Better"))
        add()
        sharing.setHidden(add(review = "Hidden"))
        val start = sharing.settings()
        assertEquals(switches(), start.switches)
        assertFalse(start.reviewedByOwner)
        assertEquals(2, start.reviewCount)

        val revision = calls.get().revision
        val off = switches(reviews = false, wishlist = false)
        val saved = sharing.setSwitches(off)
        assertEquals(off, saved.switches)
        assertTrue(saved.reviewedByOwner)
        assertEquals(2, saved.reviewCount)
        assertEquals(saved, sharing.settings())
        assertEquals(revision, calls.get().revision)
        assertFalse(SharingCalls(server.sharing, newAccount()).settings().reviewedByOwner)
    }

    // Items for a cover.

    @Test
    fun findsOnlyVisibleItems() = test {
        val item = add()
        val wish = wish()
        val editions = calls.get().items.associate { it.id to it.recordId }
        assertEquals(editions[item], sharing.record(item))
        assertEquals(editions[wish], sharing.record(wish))

        val unknown = Uuid.random().toString()
        val other = newAccount()
        val bobs = AccountCalls(server.library, other).addItem(CART, 0).itemId
        val messages = mutableListOf(
            notFound { sharing.record(unknown) },
            notFound { sharing.record("x") },
            notFound { sharing.record(bobs) },
            notFound { SharingCalls(server.sharing, unknown).record(item) },
            notFound { SharingCalls(server.sharing, other).record(item) },
        )
        sharing.setHidden(item)
        messages += notFound { sharing.record(item) }
        sharing.setSwitches(switches(wishlist = false))
        messages += notFound { sharing.record(wish) }
        assertEquals(1, messages.distinct().size)
        sharing.setHidden(item, false)
        assertEquals(editions[item], sharing.record(item))
    }

    // Accounts.

    @Test
    fun rejectsUnknownAccountInEveryCall() = test {
        for (account in listOf(Uuid.random().toString(), "x", "")) with(SharingCalls(server.sharing, account)) {
            val calls = listOf<suspend () -> Unit>(
                { settings() },
                { setSwitches(switches()) },
                { setHidden("x") },
                { removeLetter() },
                { outline() },
                { items() },
                { counter() },
            )
            assertEquals(1, calls.map { notFound(it) }.distinct().size)
        }
        val unreviewed = newAccount()
        for (id in listOf(unreviewed, "x")) assertStatus(GrpcStatusCode.INVALID_ARGUMENT) {
            server.sharing.updateSharingSettings(UpdateSharingSettingsRequest { accountId = id })
        }
        assertFalse(SharingCalls(server.sharing, unreviewed).settings().reviewedByOwner)
    }

    @Test
    fun accountsShareNothing() = test {
        val item = add(review = "Good")
        wish()
        val before = sharing.visit()
        val other = SharingCalls(server.sharing, newAccount())
        val own = notFound { other.setHidden(item) }
        assertEquals(notFound { other.setHidden(Uuid.random().toString()) }, own)
        other.setSwitches(switches(ratings = false, wishlist = false))
        assertEquals(0, other.visit().library.items.size)
        assertEquals(0, other.settings().reviewCount)
        val after = sharing.visit()
        assertEquals(before.library, after.library)
        assertEquals(before.version, after.version)
        assertEquals(before.sharingCounter, after.sharingCounter)
    }

    // Changes at the same time.

    @Test
    fun readsWithoutWaitingForTheOwner() = test {
        val item = add(review = "Good")
        val before = sharing.visit()
        val sql = "SELECT 1 FROM account WHERE id = '$account' FOR UPDATE; " +
            "UPDATE item SET hidden = true WHERE id = '$item'"
        server.duringTransaction(sql) {
            withTimeout(5.seconds) {
                assertEquals(before.version, sharing.visit().version)
                sharing.record(item)
                sharing.counter()
                sharing.settings()
            }
        }
    }

    @Test
    fun answerIsFromOneMoment() = test {
        val hidden = add()
        val item = add()
        val start = sharing.counter()
        coroutineScope {
            val writes = async {
                repeat(60) { index ->
                    sharing.setHidden(hidden, index % 2 == 0)
                    val status = calls.createStatus("Lent", "#aabbcc").statusId
                    calls.setStatus(item, custom(status))
                    val cut = calls.deleteStatus(status, BuiltInStatus.FINISHED).cutStatuses.statuses.single()
                    // It doesn't raise the counter.
                    calls.deleteCutStatus(cut.id)
                }
            }
            var reads = 0
            while (writes.isActive) {
                // Each round has 4 changes. The first one hides or shows the item, and the status exists after the third one.
                fun changes(counter: Long) = counter - start
                fun visibleItems(changes: Long) = if (changes > 0 && (changes - 1) / 4 % 2 == 0L) 1 else 2
                fun usedStatuses(changes: Long) = if (changes % 4 == 3L) 1 else 0

                val answer = sharing.outline()
                val outline = answer.outline
                val changes = changes(answer.sharingCounter)
                assertEquals(visibleItems(changes), outline.itemHashes.size / 16)
                assertEquals(usedStatuses(changes), outline.customStatuses.size)
                assertEquals(usedStatuses(changes), outline.customStatusNumbers[outline.customStatusNumbers.size - 1].toInt())

                val part = sharing.items()
                assertEquals(visibleItems(changes(part.sharingCounter)), part.items.size)
                val used = part.items.last().status.kind is ItemStatus.Kind.CustomStatusId
                assertEquals(usedStatuses(changes(part.sharingCounter)), if (used) 1 else 0)
                reads++
            }
            writes.await()
            assertTrue(reads > 10, "$reads")
        }
    }

    @Test
    fun parallelChangesKeepRevisionAndCounter() = test {
        val items = List(5) { add() }
        val start = calls.get().revision
        val counter = sharing.counter()
        inParallel(40) { index ->
            if (index % 4 == 0) sharing.setSwitches(switches(dates = index % 8 == 0))
            else sharing.setHidden(items[index % items.size], index % 3 == 0)
        }
        assertEquals(start + 30, calls.get().revision)
        assertEquals(counter + 40, sharing.counter())
    }

    // The database.

    @Test
    fun databaseRejectsBrokenInvariants() = test {
        val statements = listOf(
            // The owner who never saved the switches has all of them on.
            "UPDATE account SET show_dates = false WHERE id = '${newAccount()}'",
            "UPDATE wing_state SET sharing_counter = -1 WHERE account_id = '$account'",
            "UPDATE item SET hidden = NULL WHERE account_id = '$account'",
        )
        add()
        for (sql in statements) {
            val failure = runCatching { server.execute(sql) }.exceptionOrNull()
            assertTrue((failure as? SQLException)?.sqlState?.startsWith("23") == true, "$sql: $failure")
        }
    }
}
