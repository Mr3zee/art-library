package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.collection.AccountLibrary
import io.github.mr3zee.artlibrary.library.collection.AccountWings
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Duration
import kotlin.time.measureTime
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import org.jetbrains.exposed.v1.core.SqlLogger
import org.jetbrains.exposed.v1.core.Transaction
import org.jetbrains.exposed.v1.core.statements.StatementContext
import org.junit.jupiter.api.Tag

/** Prints the queries and the time of one load of a library with 2,000 books. It has no limit for the time: compare two versions on one machine. */
class LibraryLoadTest {
    @Test
    @Tag("timing")
    fun loadOfALibraryWith2000Books() = TestServer().use { server ->
        runBlocking {
            val account = server.register("ann").account.id
            server.execute(library(account))
            val calls = AccountCalls(server.library, account)
            val sharing = SharingCalls(server.sharing, account).also { it.confirm() }
            val library = calls.get()
            assertEquals(listOf(2_000, 4_000, 11), listOf(library.items.size, library.items.sumOf { it.experiences.size }, library.shelves.size))
            assertEquals(2_000, sharing.outline().outline.itemHashes.size / 16)

            println("GetLibrary with 2,000 books: ${queriesOfLoad(server, Uuid.parse(account))} queries, ${times { calls.get() }}")
            println("GetSharedOutline with 2,000 books: ${times { sharing.outline() }}")
        }
    }

    private suspend fun queriesOfLoad(server: TestServer, account: Uuid): Int {
        var queries = 0
        val logger = object : SqlLogger {
            override fun log(context: StatementContext, transaction: Transaction) {
                queries++
            }
        }
        ServiceDatabase.open("library", server.database).use { database ->
            database.query {
                addLogger(logger)
                val state = AccountWings(account, BOOKS_ONLY).opened(Wing.BOOKS)
                AccountLibrary(this, account, state.wing).load(state.revision)
            }
        }
        return queries
    }

    private suspend fun times(call: suspend () -> Unit): String {
        repeat(WARM_UP) { call() }
        val times = List(RUNS) { measureTime { call() } }.sorted()
        fun at(share: Double): Duration = times[(RUNS * share).toInt()]
        return "median ${at(0.5)}, fastest 10% ${at(0.1)}, slowest 5% ${at(0.95)}"
    }

    /** 10 more shelves with 190 books each, 100 books on the cart, 2 reads for each book, and some of everything else that a load reads. */
    private fun library(account: String) = """
        INSERT INTO shelf (id, account_id, wing, name, position) SELECT gen_random_uuid(), '$account', 'BOOKS', 'Shelf ' || n, n FROM generate_series(1, 10) n;
        INSERT INTO item (id, account_id, wing, kind, record_id, shelf_id, position, built_in_status, added_at)
            SELECT gen_random_uuid(), '$account', 'BOOKS', 'BOOK', gen_random_uuid(), shelf.id, n, 'FINISHED', now()
            FROM shelf, generate_series(0, 189) n WHERE shelf.position > 0;
        INSERT INTO item (id, account_id, wing, kind, record_id, position, tray, added_at)
            SELECT gen_random_uuid(), '$account', 'BOOKS', 'BOOK', gen_random_uuid(), n, n / 10, now() FROM generate_series(0, 99) n;
        INSERT INTO experience (id, item_id, kind, date, rating_quarters, review)
            SELECT gen_random_uuid(), item.id, item.kind, '202' || n, 32, repeat('Good. ', 10) FROM item, generate_series(1, 2) n;
        INSERT INTO private_notes (item_id, kind, text) SELECT id, kind, 'Mine' FROM item WHERE position % 10 = 0;
        INSERT INTO crossed_out_line (id, item_id, item_kind, kind, text) SELECT gen_random_uuid(), id, kind, 'NOTES', 'Old' FROM item WHERE position % 20 = 0;
        ANALYZE;
    """.trimIndent()

    private companion object {
        const val WARM_UP = 200
        const val RUNS = 300
    }
}
