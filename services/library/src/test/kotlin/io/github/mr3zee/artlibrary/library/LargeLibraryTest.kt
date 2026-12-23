package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.library.collection.AccountLibrary
import io.github.mr3zee.artlibrary.library.sharing.SharedLibraryLimits
import io.github.mr3zee.artlibrary.library.sharing.SharingSwitches
import io.github.mr3zee.artlibrary.library.sharing.VisibleItems
import io.github.mr3zee.artlibrary.library.v1.BookFormat
import org.junit.jupiter.api.Tag
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlin.time.measureTime
import kotlin.time.measureTimedValue
import kotlin.uuid.Uuid
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import org.jetbrains.exposed.v1.core.SqlLogger
import org.jetbrains.exposed.v1.core.Transaction
import org.jetbrains.exposed.v1.core.statements.StatementContext

class LargeLibraryTest {
    @Test
    @Tag("timing")
    fun loadsLargeLibraryInOneMessage() = TestServer().use { server ->
        runBlocking {
            val account = server.register("ann").account.id
            // Two bytes for each character in UTF-8: the reviews have 60 MB.
            val review = "repeat('ж', ${LibraryLimits.REVIEW_MAX_LENGTH})"
            server.execute(insertItems(account, count = 3_000, review))
            val calls = AccountCalls(server.library, account)
            val (library, duration) = measureTimedValue { calls.get() }
            println("GetLibrary with 3,000 items and 60 MB of reviews: $duration")

            assertEquals(3_000, library.items.size)
            assertEquals(3_000, library.shelves.single().itemIds.size)
            assertTrue(library.items.all { it.reads.single().content.review.length == LibraryLimits.REVIEW_MAX_LENGTH })
            // The gateway waits for 10 seconds.
            assertTrue(duration < 10.seconds, "$duration")

            val (_, moveDuration) = measureTimedValue {
                calls.moveItem(library.shelves.single().itemIds.last(), shelf(library.shelves.single().id), 0)
            }
            println("MoveItem to the start of a shelf with 3,000 items: $moveDuration")
        }
    }

    @Test
    fun numberOfQueriesDoesNotDependOnNumberOfItems() = runBlocking {
        val counts = listOf(1, 3_000).map { count ->
            ServiceDatabase.open("library", TestPostgres.createDatabase()).use { database ->
                val account = Uuid.random()
                val queries = mutableListOf<String>()
                database.query {
                    exec("INSERT INTO account VALUES ('$account', 'ann', 'Ann', 'x', 'MEMBER', 0, now())")
                    exec("INSERT INTO shelf VALUES ('${Uuid.random()}', '$account', 'S', 0)")
                    exec(insertItems(account.toString(), count, review = "'Good.'"))
                }
                val logger = object : SqlLogger {
                    override fun log(context: StatementContext, transaction: Transaction) {
                        queries += context.sql(transaction)
                    }
                }
                val library = database.query {
                    addLogger(logger)
                    AccountLibrary(this, account).load(revision = 0)
                }
                assertEquals(count, library.items.sumOf { it.reads.size })
                val ownQueries = queries.size
                val shared = database.query {
                    addLogger(logger)
                    VisibleItems(account, SharingSwitches(true, true, true, true)).library("Ann")
                }
                assertEquals(count, shared.shelves.single().items.sumOf { it.reads.size })
                ownQueries to queries.size - ownQueries
            }
        }
        assertEquals(listOf(4 to 5, 4 to 5), counts)
    }

    @Test
    @Tag("timing")
    fun sharesLargestLibrary() = TestServer().use { server ->
        runBlocking {
            val account = server.register("ann").account.id
            val sharing = SharingCalls(server.sharing, account)
            val calls = AccountCalls(server.library, account)
            // Together 40 MB of reviews.
            server.execute(insertItems(account, SharedLibraryLimits.MAX_ITEMS, "repeat('ж', 1000)"))
            repeat(3) {
                val (answer, duration) = measureTimedValue { sharing.visit() }
                val bytes = answer.library.toBytes().size
                println("GetSharedLibrary with 20,000 items, ${bytes / 1_000} kB: $duration")
                assertEquals(SharedLibraryLimits.MAX_ITEMS, answer.library.items.size)
                assertTrue(duration < 10.seconds, "$duration")
            }
            sharing.setSwitches(switches(reviews = false))
            repeat(3) {
                val (answer, duration) = measureTimedValue { sharing.visit() }
                println("The same without reviews, ${answer.library.toBytes().size / 1_000} kB: $duration")
            }
            println("GetSharingCounter: ${measureTime { sharing.counter() }}")

            // The owner changes the library during the reads.
            val item = calls.get().items.first().id
            coroutineScope {
                val reads = List(4) { async { sharing.visit() } }
                var changes = 0
                var slowest = Duration.ZERO
                while (reads.any { it.isActive }) {
                    slowest = maxOf(slowest, measureTime { calls.setFormat(item, if (changes++ % 2 == 0) BookFormat.PAPER else null) })
                }
                println("$changes changes of the owner during 4 reads, the slowest: $slowest")
                assertTrue(slowest < 2.seconds, "$slowest")
            }

            // One item too much.
            calls.addItem(CART, 0)
            assertTooLarge(sharing)
            sharing.setSwitches(switches(wishlist = false))
            assertEquals(SharedLibraryLimits.MAX_ITEMS, sharing.visit().library.items.size)
            sharing.setSwitches(switches())
            assertTooLarge(sharing)
            sharing.setHidden(item)
            assertEquals(SharedLibraryLimits.MAX_ITEMS, sharing.visit().library.items.size)
        }
    }

    @Test
    fun limitsOnlyVisibleData() = TestServer().use { server ->
        runBlocking {
            val account = server.register("ann").account.id
            val sharing = SharingCalls(server.sharing, account)
            val calls = AccountCalls(server.library, account)

            val item = calls.addItem(shelf(calls.get().shelves.single().id), 0).itemId
            fun addReads(count: Int) = server.execute(
                "INSERT INTO read (id, item_id, date) " +
                    "SELECT gen_random_uuid(), '$item', '2020' FROM generate_series(1, $count)",
            )
            addReads(SharedLibraryLimits.MAX_READS_OF_ITEM)
            assertEquals(SharedLibraryLimits.MAX_READS_OF_ITEM, sharing.visit().library.items.single().reads.size)
            addReads(1)
            assertTooLarge(sharing)
            // The number of reads is visible also without the dates.
            sharing.setSwitches(switches(dates = false))
            assertTooLarge(sharing)
            sharing.setHidden(item)
            assertEquals(0, sharing.visit().library.items.size)
            calls.removeItem(item)

            // The reviews are 48 kB smaller than 64 MiB. The IDs make the answer larger than the limit.
            sharing.setSwitches(switches())
            server.execute(insertItems(account, count = 3_353, "repeat('ж', ${LibraryLimits.REVIEW_MAX_LENGTH})"))
            assertTooLarge(sharing)
            sharing.setSwitches(switches(reviews = false))
            assertEquals(3_353, sharing.visit().library.items.size)
            sharing.setSwitches(switches())
            server.execute("UPDATE item SET hidden = true WHERE position < 53")
            assertEquals(3_300, sharing.visit().library.items.size)

            fun addShelves(from: Int, to: Int) = server.execute(
                "INSERT INTO shelf SELECT gen_random_uuid(), '$account', 'S', n FROM generate_series($from, $to) n",
            )
            addShelves(1, SharedLibraryLimits.MAX_SHELVES - 1)
            assertEquals(SharedLibraryLimits.MAX_SHELVES, sharing.visit().library.shelves.size)
            addShelves(SharedLibraryLimits.MAX_SHELVES, SharedLibraryLimits.MAX_SHELVES)
            assertTooLarge(sharing)
        }
    }

    private suspend fun assertTooLarge(sharing: SharingCalls) {
        val message = assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { sharing.visit() }
        assertEquals("This library is too large for a visit.", message)
    }

    private fun insertItems(account: String, count: Int, review: String) = """
        WITH new_item AS (
            INSERT INTO item (id, account_id, edition_id, shelf_id, position, built_in_status, added_at)
            SELECT gen_random_uuid(), '$account', gen_random_uuid(),
                (SELECT id FROM shelf WHERE account_id = '$account'), number - 1, 'READ', now()
            FROM generate_series(1, $count) number
            RETURNING id
        )
        INSERT INTO read (id, item_id, date, rating, review)
        SELECT gen_random_uuid(), id, '2020-03', 8, $review FROM new_item
    """.trimIndent()
}
