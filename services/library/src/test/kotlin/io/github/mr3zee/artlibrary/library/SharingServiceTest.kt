package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.SharedLibrary
import io.github.mr3zee.artlibrary.library.v1.SharingSwitches
import io.github.mr3zee.artlibrary.library.v1.UpdateProfileRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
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
        shelf = calls.get().shelves.single().id
        block()
        checkFilter()
    }

    private suspend fun checkFilter() {
        assertEquals(calls.get().visible("Name", sharing.settings().switches), room())
    }

    private suspend fun room(): SharedLibrary = sharing.visit().library

    private suspend fun add(rating: Int? = 7, review: String? = null): String =
        calls.addItem(shelf(shelf), Int.MAX_VALUE).itemId.also { calls.addRead(it, content("2024-05", rating, review)) }

    private suspend fun wish(): String = calls.addItem(CART, Int.MAX_VALUE).itemId

    private suspend fun notFound(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.NOT_FOUND, call)

    // The visible library.

    @Test
    fun showsTheRoom() = test {
        val first = add(review = "Good")
        val second = add(rating = null)
        val wish = wish()
        calls.createShelf("Empty", 0)
        val room = room()
        assertEquals("Name", room.ownerDisplayName)
        assertEquals(listOf("Empty" to emptyList(), "My books" to listOf(first, second)), room.shelves.map { it.name to it.itemIds })
        assertEquals(listOf(wish), room.cart.itemIds)
        assertEquals(listOf(first, second, wish), room.items.map { it.id })
        assertEquals(listOf(true, true, false), room.items.map { it.presence.hasStatus })
        assertFalse(room.items[1].reads.single().presence.hasRating)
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
        assertEquals(listOf(wishes[1]), withHidden.library.cart.itemIds)

        for (id in hidden) calls.removeItem(id)
        val afterDelete = sharing.visit()
        assertContentEquals(afterDelete.library.toBytes(), withHidden.library.toBytes())
        assertEquals(afterDelete.version, withHidden.version)
    }

    @Test
    fun cartThatIsOffIsNotAnEmptyCart() = test {
        val wish = wish()
        sharing.setHidden(wish)
        val hidden = room()
        assertTrue(hidden.presence.hasCart)
        assertEquals(emptyList(), hidden.cart.itemIds)
        calls.removeItem(wish)
        assertEquals(hidden, room())

        sharing.setSwitches(switches(wishlist = false))
        assertFalse(room().presence.hasCart)
    }

    @Test
    fun eachSwitchRemovesItsData() = test {
        val item = add(review = "Good")
        calls.addRead(item, content("2025", rating = 9))
        val wish = wish()
        suspend fun reads(switches: SharingSwitches): List<List<Any?>> {
            sharing.setSwitches(switches)
            checkFilter()
            return room().items.first().reads.map {
                listOf(
                    if (it.presence.hasDate) it.date else null,
                    if (it.presence.hasRating) it.rating else null,
                    if (it.presence.hasReview) it.review else null,
                )
            }
        }
        assertEquals(listOf(listOf("2025", null, null), listOf("2024-05", null, "Good")), reads(switches(ratings = false)))
        assertEquals(listOf(listOf("2025", 9, null), listOf("2024-05", 7, null)), reads(switches(reviews = false)))
        // The reads keep their order.
        assertEquals(listOf(listOf(null, 9, null), listOf(null, 7, "Good")), reads(switches(dates = false)))
        // The number of reads stays visible.
        val none = switches(ratings = false, dates = false, reviews = false, wishlist = false)
        assertEquals(List(2) { listOf(null, null, null) }, reads(none))
        assertEquals(listOf(item), room().items.map { it.id })
        assertEquals("Name", room().ownerDisplayName)
        sharing.setSwitches(switches())
        assertEquals(listOf(wish), room().cart.itemIds)
    }

    @Test
    fun showsTheNewDisplayName() = test {
        val version = sharing.visit().version
        suspend fun rename(name: String) = server.accounts.updateProfile(UpdateProfileRequest {
            accountId = account
            displayName = name
        })
        rename("Ann")
        assertEquals("Ann", room().ownerDisplayName)
        assertNotEquals(version, sharing.visit().version)
        rename("Name")
        assertEquals(version, sharing.visit().version)
    }

    // The version and the counter.

    @Test
    fun versionIgnoresInvisibleChanges() = test {
        val book = add()
        val other = add()
        sharing.setHidden(book)
        val before = sharing.visit()
        assertEquals(16, before.version.size)

        calls.addRead(book, content("2025", rating = 1, review = "No"))
        calls.moveItem(book, shelf(shelf), 1)
        calls.moveItem(book, shelf(shelf), 0)
        calls.setStatus(book, custom(calls.createStatus("Lent", "#aabbcc").statusId))
        assertEquals(before.sharingCounter, sharing.counter())
        sharing.setHidden(add())
        sharing.setHidden(book)
        // No review exists.
        sharing.setSwitches(switches(reviews = false))
        val after = sharing.visit()
        assertEquals(before.version, after.version)
        assertEquals(before.library, after.library)
        assertEquals(before.sharingCounter + 3, after.sharingCounter)

        calls.setStatus(other, builtIn(BuiltInStatus.DROPPED))
        assertNotEquals(before.version, sharing.visit().version)
    }

    @Test
    fun counterIncreasesWithEachChangeOfSharing() = test {
        assertEquals(0, sharing.counter())
        val item = add()
        assertEquals(0, sharing.counter())
        sharing.setHidden(item)
        assertEquals(1, sharing.counter())
        // The same value counts too.
        sharing.setHidden(item)
        assertEquals(2, sharing.counter())
        sharing.setSwitches(switches())
        assertEquals(3, sharing.counter())
        notFound { sharing.setHidden("x") }
        assertEquals(3, sharing.counter())
        assertEquals(3, sharing.visit().sharingCounter)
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
            calls.updateRead(read().readId, content("2021")),
            calls.deleteRead(read().readId),
            calls.setStatus(item, custom(status)),
            calls.deleteStatus(status, BuiltInStatus.READ),
            calls.deleteShelf(shelf, second),
        )
        for (change in changes) assertTrue(change.items.single().hidden)
        assertEquals(emptyList(), room().items)
        shelf = second
    }

    @Test
    fun switchesStartOnAndUnreviewed() = test {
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
        val editions = calls.get().items.associate { it.id to it.editionId }
        assertEquals(editions[item], sharing.edition(item))
        assertEquals(editions[wish], sharing.edition(wish))

        val unknown = Uuid.random().toString()
        val other = newAccount()
        val bobs = AccountCalls(server.library, other).addItem(CART, 0).itemId
        val messages = mutableListOf(
            notFound { sharing.edition(unknown) },
            notFound { sharing.edition("x") },
            notFound { sharing.edition(bobs) },
            notFound { SharingCalls(server.sharing, unknown).edition(item) },
            notFound { SharingCalls(server.sharing, other).edition(item) },
        )
        sharing.setHidden(item)
        messages += notFound { sharing.edition(item) }
        sharing.setSwitches(switches(wishlist = false))
        messages += notFound { sharing.edition(wish) }
        assertEquals(1, messages.distinct().size)
        sharing.setHidden(item, false)
        assertEquals(editions[item], sharing.edition(item))
    }

    // Accounts.

    @Test
    fun rejectsUnknownAccountInEveryCall() = test {
        for (account in listOf(Uuid.random().toString(), "x", "")) with(SharingCalls(server.sharing, account)) {
            val calls = listOf<suspend () -> Unit>(
                { settings() },
                { setSwitches(switches()) },
                { setHidden("x") },
                { visit() },
                { counter() },
            )
            assertEquals(1, calls.map { notFound(it) }.distinct().size)
        }
        for (id in listOf(account, "x")) assertStatus(GrpcStatusCode.INVALID_ARGUMENT) {
            server.sharing.updateSharingSettings(UpdateSharingSettingsRequest { accountId = id })
        }
        assertFalse(sharing.settings().reviewedByOwner)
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
                sharing.edition(item)
                sharing.counter()
                sharing.settings()
            }
        }
    }

    @Test
    fun answerIsFromOneMoment() = test {
        val hidden = add()
        val item = add()
        coroutineScope {
            val writes = async {
                repeat(60) { index ->
                    // The counter is odd when the item is hidden.
                    sharing.setHidden(hidden, index % 2 == 0)
                    val status = calls.createStatus("Lent", "#aabbcc").statusId
                    calls.setStatus(item, custom(status))
                    calls.deleteStatus(status, BuiltInStatus.READ)
                }
            }
            var reads = 0
            while (writes.isActive) {
                val answer = sharing.visit()
                assertEquals(if (answer.sharingCounter % 2 == 1L) 1 else 2, answer.library.items.size)
                val status = answer.library.items.last().status.kind
                val used = listOfNotNull((status as? ItemStatus.Kind.CustomStatusId)?.value)
                assertEquals(used, answer.library.customStatuses.map { it.id })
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
        inParallel(40) { index ->
            if (index % 4 == 0) sharing.setSwitches(switches(dates = index % 8 == 0))
            else sharing.setHidden(items[index % items.size], index % 3 == 0)
        }
        assertEquals(start + 30, calls.get().revision)
        assertEquals(40, sharing.counter())
    }

    // The database.

    @Test
    fun databaseRejectsBrokenInvariants() = test {
        val statements = listOf(
            "UPDATE account SET show_dates = false WHERE id = '$account'",
            "UPDATE account SET sharing_counter = -1 WHERE id = '$account'",
            "UPDATE item SET hidden = NULL WHERE account_id = '$account'",
        )
        add()
        for (sql in statements) {
            val failure = runCatching { server.execute(sql) }.exceptionOrNull()
            assertTrue((failure as? SQLException)?.sqlState?.startsWith("23") == true, "$sql: $failure")
        }
    }
}
