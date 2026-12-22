package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.library.collection.AccountLibrary
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds
import kotlin.time.measureTimedValue
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import org.jetbrains.exposed.v1.core.SqlLogger
import org.jetbrains.exposed.v1.core.Transaction
import org.jetbrains.exposed.v1.core.statements.StatementContext

class LargeLibraryTest {
    @Test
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
                val library = database.query {
                    addLogger(object : SqlLogger {
                        override fun log(context: StatementContext, transaction: Transaction) {
                            queries += context.sql(transaction)
                        }
                    })
                    AccountLibrary(this, account).load(revision = 0)
                }
                assertEquals(count, library.items.sumOf { it.reads.size })
                queries.size
            }
        }
        assertEquals(listOf(4, 4), counts)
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
