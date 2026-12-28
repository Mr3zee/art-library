package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.collection.AccountLibrary
import io.github.mr3zee.artlibrary.library.collection.AccountWings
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
import io.github.mr3zee.artlibrary.library.v1.ItemKind as ProtoItemKind
import io.github.mr3zee.artlibrary.library.v1.Wing as ProtoWing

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
            assertTrue(library.items.all { it.experiences.single().content.review.length == LibraryLimits.REVIEW_MAX_LENGTH })
            // The gateway waits for 10 seconds.
            assertTrue(duration < 10.seconds, "$duration")

            val (_, moveDuration) = measureTimedValue {
                calls.moveItem(library.shelves.single().itemIds.last(), shelf(library.shelves.single().id), 0)
            }
            println("MoveItem to the start of a shelf with 3,000 items: $moveDuration")
        }
    }

    /** Reviews and private notes together have 60 MB, and the largest message has 64 MiB. */
    @Test
    @Tag("timing")
    fun loadsLargeLibraryWithPrivateNotesInOneMessage() = TestServer().use { server ->
        runBlocking {
            val account = server.register("ann").account.id
            server.execute(insertItems(account, count = 1_500, "repeat('ж', ${LibraryLimits.REVIEW_MAX_LENGTH})"))
            server.execute("INSERT INTO private_notes (item_id, kind, text) SELECT id, kind, repeat('ж', ${LibraryLimits.PRIVATE_NOTES_MAX_LENGTH}) FROM item")
            val (library, duration) = measureTimedValue { AccountCalls(server.library, account).get() }
            println("GetLibrary with 1,500 items, 30 MB of reviews, and 30 MB of private notes: $duration")
            assertEquals(1_500, library.items.count { it.privateNotes.length == LibraryLimits.PRIVATE_NOTES_MAX_LENGTH })
            assertTrue(duration < 10.seconds, "$duration")
        }
    }

    @Test
    fun numberOfQueriesDoesNotDependOnNumberOfItems() = runBlocking {
        val counts = listOf(1, 3_000).map { count ->
            ServiceDatabase.open("library", TestPostgres.createDatabase()).use { database ->
                val account = Uuid.random()
                val queries = mutableListOf<String>()
                database.query {
                    exec("INSERT INTO account VALUES ('$account', 'ann', 'Ann', 'x', 'MEMBER', now())")
                    AccountWings(account, BOOKS_ONLY).open(Wing.BOOKS)
                    exec(insertItems(account.toString(), count, review = "'Good.'"))
                }
                val logger = object : SqlLogger {
                    override fun log(context: StatementContext, transaction: Transaction) {
                        queries += context.sql(transaction)
                    }
                }
                val library = database.query {
                    addLogger(logger)
                    AccountLibrary(this, account, Wing.BOOKS).load(revision = 0)
                }
                assertEquals(count, library.items.sumOf { it.experiences.size })
                val ownQueries = queries.size
                fun isPrivate(query: String) = "private_notes" in query || "crossed_out_line" in query || "delivery" in query
                assertEquals(3, queries.count(::isPrivate))
                val visible = VisibleItems(account, Wing.BOOKS, SharingSwitches(true, true, true, true, true), setOf(ItemKind.BOOK))
                val outline = database.query {
                    addLogger(logger)
                    visible.outline("Ann", listOf(Wing.BOOKS))
                }
                assertEquals(count, outline.shelves.single().itemCount)
                val outlineQueries = queries.size - ownQueries
                val part = database.query {
                    addLogger(logger)
                    visible.items(after = null, readsOfItem = null)
                }
                assertEquals(0, queries.drop(ownQueries).count(::isPrivate))
                assertEquals(minOf(count, 500), part?.items?.sumOf { it.reads.size })
                Triple(ownQueries, outlineQueries, queries.size - ownQueries - outlineQueries)
            }
        }
        // The outline has one more query for each 1,000 items.
        assertEquals(listOf(Triple(12, 5, 5), Triple(12, 7, 4)), counts)
    }

    @Test
    @Tag("timing")
    fun sharesLargestLibrary() = TestServer().use { server ->
        runBlocking {
            val account = server.register("ann").account.id
            val sharing = SharingCalls(server.sharing, account).also { it.confirm() }
            val calls = AccountCalls(server.library, account)
            // Together 100 MB of reviews.
            server.execute(insertItems(account, SharedLibraryLimits.MAX_ITEMS, "repeat('ж', 250)"))
            repeat(3) {
                val (answer, duration) = measureTimedValue { sharing.outline() }
                println("GetSharedOutline with 200,000 items: $duration")
                assertEquals(SharedLibraryLimits.MAX_ITEMS, answer.outline.itemHashes.size / 16)
                assertTrue(duration < 10.seconds, "$duration")
            }
            val (visit, duration) = measureTimedValue { sharing.visit() }
            println("All ${visit.pages} parts with the outline: $duration")
            val last = visit.library.items.let { it[it.size - 501].id }
            println("GetSharedItems at the end: ${measureTime { assertEquals(500, sharing.items(last).items.size) }}")
            println("GetSharingCounter: ${measureTime { sharing.counter() }}")

            // The owner changes the library during the reads.
            val item = visit.library.items.first().id
            coroutineScope {
                val reads = List(4) { async { sharing.outline() } }
                var changes = 0
                var slowest = Duration.ZERO
                while (reads.any { it.isActive }) {
                    slowest = maxOf(slowest, measureTime { calls.setFormat(item, if (changes++ % 2 == 0) BookFormat.PAPER else null) })
                }
                println("$changes changes of the owner during 4 reads, the slowest: $slowest")
                // A read that stops the owner lets only a few changes through. The number doesn't depend on the speed of the machine, because
                // the reads get slower together with the changes.
                assertTrue(changes >= MIN_CHANGES, "$changes")
            }

            // One item too much.
            calls.addItem(CART, 0)
            assertTooLarge(sharing)
            sharing.setSwitches(switches(wishlist = false))
            assertEquals(SharedLibraryLimits.MAX_ITEMS, sharing.outline().outline.itemHashes.size / 16)
            sharing.setSwitches(switches())
            assertTooLarge(sharing)
            sharing.setHidden(item)
            assertEquals(SharedLibraryLimits.MAX_ITEMS, sharing.outline().outline.itemHashes.size / 16)
        }
    }

    @Test
    fun limitsOnlyVisibleData() = TestServer().use { server ->
        runBlocking {
            val account = server.register("ann").account.id
            val sharing = SharingCalls(server.sharing, account).also { it.confirm() }
            val calls = AccountCalls(server.library, account)

            val item = calls.addItem(shelf(calls.get().shelves.single().id), 0).itemId
            fun addReads(count: Int) = server.execute(
                "INSERT INTO experience (id, item_id, kind, date) " +
                    "SELECT gen_random_uuid(), '$item', 'BOOK', '2020' FROM generate_series(1, $count)",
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
            calls.deleteItem(item)

            fun addShelves(from: Int, to: Int) = server.execute(
                "INSERT INTO shelf (id, account_id, wing, name, position) SELECT gen_random_uuid(), '$account', 'BOOKS', 'S', n FROM generate_series($from, $to) n",
            )
            addShelves(1, SharedLibraryLimits.MAX_SHELVES - 1)
            assertEquals(SharedLibraryLimits.MAX_SHELVES, sharing.visit().library.shelves.size)
            addShelves(SharedLibraryLimits.MAX_SHELVES, SharedLibraryLimits.MAX_SHELVES)
            assertTooLarge(sharing)
        }
    }

    /** The seasons of one item always go into one message. */
    @Test
    fun limitsTheVisibleSeasonsOfOneItem() = TestServer(instanceWings = Wing.entries.toSet()).use { server ->
        runBlocking {
            val account = server.register("ann").account.id
            val calls = AccountCalls(server.library, account, ProtoWing.VIDEO).also { it.openWing() }
            val sharing = SharingCalls(server.sharing, account, ProtoWing.VIDEO).also { it.confirm() }
            suspend fun add() = calls.addItem(shelf(calls.get().shelves.single().id), 0, itemKind = ProtoItemKind.SERIES).itemId
            suspend fun checkVisit() = assertEquals(calls.get().visible("Name", sharing.settings().switches, listOf(ProtoWing.BOOKS, ProtoWing.VIDEO)), sharing.visit().library)
            fun addSeasons(item: String, from: Int, to: Int, review: String) = server.execute(
                "INSERT INTO season_progress (item_id, season, episodes, opinion_review) SELECT '$item', n, 1, $review FROM generate_series($from, $to) n",
            )
            val longest = "repeat('ж', ${LibraryLimits.REVIEW_MAX_LENGTH})"
            val series = List(3) { add() }
            for (item in series) addSeasons(item, 1, 13, longest)
            checkVisit()
            // 256 KiB have a place for 13 of the longest reviews, and each page has a place for one of these items.
            assertEquals(3, sharing.visit().pages)
            addSeasons(series[0], 14, 14, longest)
            assertTooLarge(sharing)
            for (off in listOf(switches(progress = false), switches(reviews = false))) {
                sharing.setSwitches(off)
                checkVisit()
                assertEquals(1, sharing.visit().pages)
            }
            sharing.setSwitches(switches())
            sharing.setHidden(series[0])
            checkVisit()

            val many = add()
            addSeasons(many, 1, SharedLibraryLimits.MAX_SEASONS_OF_ITEM, "NULL")
            checkVisit()
            addSeasons(many, 1_001, 1_001, "NULL")
            assertTooLarge(sharing)
        }
    }

    /** 67 MB of reviews were too large for one message. Each part has a limit for its bytes and for its reads. */
    @Test
    fun longReviewsNeedMoreParts() = TestServer().use { server ->
        runBlocking {
            val account = server.register("ann").account.id
            val sharing = SharingCalls(server.sharing, account).also { it.confirm() }
            server.execute(insertItems(account, count = 3_353, "repeat('ж', ${LibraryLimits.REVIEW_MAX_LENGTH})"))
            val visit = sharing.visit()
            assertEquals(3_353, visit.library.items.size)
            // 19 reviews of 20 kB fit into one part.
            assertEquals(3_353 / 19 + 1, visit.pages)
            sharing.setSwitches(switches(reviews = false))
            assertEquals(7, sharing.visit().pages)
        }
    }

    /** The review of an opinion needs the same place as the one of a read. */
    @Test
    fun longOpinionsNeedMoreParts() = TestServer().use { server ->
        runBlocking {
            val account = server.register("ann").account.id
            val sharing = SharingCalls(server.sharing, account).also { it.confirm() }
            server.execute(insertItems(account, count = 40, "NULL"))
            server.execute("UPDATE item SET opinion_rating_quarters = 8, opinion_review = repeat('ж', ${LibraryLimits.REVIEW_MAX_LENGTH})")
            val visit = sharing.visit()
            assertEquals(40, visit.library.items.count { it.opinion.review.length == LibraryLimits.REVIEW_MAX_LENGTH && it.reads.size == 1 })
            assertEquals(40 / 19 + 1, visit.pages)
            sharing.setSwitches(switches(reviews = false))
            assertEquals(1, sharing.visit().pages)

            // The first item with its opinion doesn't fit into one part.
            server.execute(
                "INSERT INTO experience (id, item_id, kind, date, review) SELECT gen_random_uuid(), (SELECT id FROM item WHERE position = 0), 'BOOK', '2020', " +
                    "n || repeat('ж', 5000) FROM generate_series(1, 100) n",
            )
            sharing.setSwitches(switches())
            val first = sharing.items()
            assertEquals(1, first.items.size)
            assertTrue(first.hasMoreReads)
            assertEquals(LibraryLimits.REVIEW_MAX_LENGTH, first.items.single().opinion.review.length)
            assertEquals(101, sharing.visit().library.items.first().reads.size)
        }
    }

    @Test
    fun oneItemWithManyReviewsNeedsMoreParts() = TestServer().use { server ->
        runBlocking {
            val account = server.register("ann").account.id
            val sharing = SharingCalls(server.sharing, account).also { it.confirm() }
            val calls = AccountCalls(server.library, account)
            val shelf = calls.get().shelves.single().id
            val items = List(3) { calls.addItem(shelf(shelf), it).itemId }
            server.execute(
                "INSERT INTO experience (id, item_id, kind, date, review) SELECT gen_random_uuid(), '${items[1]}', 'BOOK', '2020', n || repeat('ж', 5000) " +
                    "FROM generate_series(1, 100) n",
            )
            val visit = sharing.visit()
            assertEquals(items, visit.library.items.map { it.id })
            assertEquals((100 downTo 1).toList(), visit.library.items[1].reads.map { it.review.trimEnd('ж').toInt() })
            assertTrue(visit.pages in 3..5, "${visit.pages}")
        }
    }

    private suspend fun assertTooLarge(sharing: SharingCalls) {
        val message = assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { sharing.outline() }
        assertEquals("This library is too large for a visit.", message)
    }

    private fun insertItems(account: String, count: Int, review: String) = """
        WITH new_item AS (
            INSERT INTO item (id, account_id, wing, kind, record_id, shelf_id, position, built_in_status, added_at)
            SELECT gen_random_uuid(), '$account', 'BOOKS', 'BOOK', gen_random_uuid(),
                (SELECT id FROM shelf WHERE account_id = '$account'), number - 1, 'FINISHED', now()
            FROM generate_series(1, $count) number
            RETURNING id
        )
        INSERT INTO experience (id, item_id, kind, date, rating_quarters, review)
        SELECT gen_random_uuid(), id, 'BOOK', '2020-03', 32, $review FROM new_item
    """.trimIndent()

    private companion object {
        /** A change needs less than 1% of the time of a read. */
        const val MIN_CHANGES = 20
    }
}
