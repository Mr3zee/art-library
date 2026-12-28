package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.collection.Libraries
import io.github.mr3zee.artlibrary.library.collection.WingState
import io.github.mr3zee.artlibrary.library.sharing.Sharing
import io.github.mr3zee.artlibrary.library.sharing.SharingSettings
import io.github.mr3zee.artlibrary.library.sharing.SharingSwitches
import java.sql.DriverManager
import java.sql.SQLException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Clock
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import org.flywaydb.core.Flyway

class SharingMigrationTest {
    private fun execute(config: DatabaseConfig, sql: String) =
        DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
            connection.createStatement().use { it.execute(sql) }
        }

    @Test
    fun existingLibraryGetsTheDefaults() = runBlocking {
        val config = TestPostgres.createDatabase()
        Flyway.configure().dataSource(config.jdbcUrl, config.user, config.password)
            .locations("classpath:db/library").target("2").load().migrate()
        val (account, shelf, item) = List(3) { Uuid.random() }
        val sql = """
            INSERT INTO account VALUES ('$account', 'ann', 'Ann', 'x', 'ADMINISTRATOR', 7, now());
            INSERT INTO shelf VALUES ('$shelf', '$account', 'S', 0);
            INSERT INTO item VALUES ('$item', '$account', '${Uuid.random()}', '$shelf', 0, 'UNREAD', NULL, NULL, now());
        """.trimIndent()
        execute(config, sql)

        ServiceDatabase.open("library", config).use { database ->
            val sharing = Sharing(database, BOOKS_ONLY)
            val kinds = setOf(ItemKind.BOOK)
            val switches = SharingSwitches(showRatings = true, showDates = true, showReviews = true, showWishlist = true, showProgress = true)
            val wings = listOf(WingState(Wing.BOOKS, revision = 7, sharingCounter = 1, isShared = true))
            assertEquals(SharingSettings(switches, isReviewed = false, wings, reviewCount = 0, hasFriendsLetter = true), sharing.settings("$account"))
            // The migration can't know whether the owner saw the card, so friends see nothing until the owner confirms it.
            val closed = sharing.sharedOutline("$account", Wing.BOOKS, kinds)
            assertEquals(Triple(0L, emptyList(), null), Triple(closed.sharingCounter, closed.content.sharedWings, closed.content.cartItemCount))
            assertTrue(sharing.updateSettings("$account", switches).hasFriendsLetter)
            val snapshot = sharing.sharedOutline("$account", Wing.BOOKS, kinds)
            assertEquals(2, snapshot.sharingCounter)
            assertEquals(listOf(1), snapshot.content.shelves.map { it.itemCount })
            assertEquals(listOf(item), sharing.sharedItems("$account", Wing.BOOKS, kinds, null, null).content?.items?.map { it.id })
            val library = Libraries(database, Clock.System, instanceWings = BOOKS_ONLY).get("$account", Wing.BOOKS)
            assertEquals(7, library.revision)
            assertEquals(listOf(false), library.items.map { it.hidden })

            // The user puts the letter away after the switches. Friends see no change.
            val counter = sharing.counter("$account", Wing.BOOKS)
            repeat(2) {
                assertFalse(sharing.removeFriendsLetter("$account").hasFriendsLetter)
                assertFalse(sharing.settings("$account").hasFriendsLetter)
            }
            assertEquals(counter, sharing.counter("$account", Wing.BOOKS))
            assertEquals(7, Libraries(database, Clock.System, instanceWings = BOOKS_ONLY).get("$account", Wing.BOOKS).revision)
            val new = Uuid.random()
            execute(config, "INSERT INTO account (id, user_name, display_name, password_hash, role, created_at) VALUES ('$new', 'bob', 'B', 'x', 'MEMBER', now())")
            assertFalse(sharing.settings("$new").hasFriendsLetter)
        }
    }

    /** Each opened wing becomes a shared one, also with the old answer "closed" and without an answer (P-163, T-148). */
    @Test
    fun eachOpenedWingBecomesShared() = runBlocking {
        val config = TestPostgres.createDatabase()
        Flyway.configure().dataSource(config.jdbcUrl, config.user, config.password)
            .locations("classpath:db/library").target("16").load().migrate()
        val (ann, bob) = List(2) { Uuid.random() }
        execute(
            config,
            """
            INSERT INTO account (id, user_name, display_name, password_hash, role, created_at, sharing_reviewed, show_dates) VALUES
                ('$ann', 'ann', 'Ann', 'x', 'MEMBER', now(), true, false), ('$bob', 'bob', 'Bob', 'x', 'MEMBER', now(), false, true);
            INSERT INTO wing_state (account_id, wing, position, revision, sharing_counter, is_shared) VALUES
                ('$ann', 'GAMES', 0, 1, 0, NULL), ('$ann', 'BOOKS', 1, 2, 5, true), ('$ann', 'VIDEO', 2, 3, 7, false), ('$bob', 'VIDEO', 0, 0, 0, NULL)
            """.trimIndent(),
        )
        ServiceDatabase.open("library", config).use { database ->
            val sharing = Sharing(database, Wing.entries.toSet())
            val settings = sharing.settings("$ann")
            assertEquals(
                listOf(WingState(Wing.GAMES, 1, 1, isShared = true), WingState(Wing.BOOKS, 2, 6, isShared = true), WingState(Wing.VIDEO, 3, 8, isShared = true)),
                settings.wings,
            )
            // The new switch starts on, also for an owner who saved the others.
            assertEquals(SharingSwitches(showRatings = true, showDates = false, showReviews = true, showWishlist = true, showProgress = true), settings.switches)
            assertEquals(listOf(WingState(Wing.VIDEO, 0, 1, isShared = true)), sharing.settings("$bob").wings)
            // The migration doesn't confirm the card for anyone. Bob never did, so friends see no wing of Bob.
            assertEquals(listOf(true, false), listOf(ann, bob).map { sharing.settings("$it").isReviewed })
            assertEquals(listOf(1L, 0L), listOf(ann to Wing.GAMES, bob to Wing.VIDEO).map { (owner, wing) -> sharing.counter("$owner", wing) })
        }
        // All switches are on until the owner saves them, also the new one.
        assertFailsWith<SQLException> { execute(config, "UPDATE account SET show_progress = false WHERE id = '$bob'") }
        execute(config, "UPDATE account SET show_progress = false WHERE id = '$ann'")
    }
}
