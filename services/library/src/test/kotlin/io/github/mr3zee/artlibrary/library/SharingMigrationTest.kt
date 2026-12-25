package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.collection.Libraries
import io.github.mr3zee.artlibrary.library.sharing.Sharing
import io.github.mr3zee.artlibrary.library.sharing.SharingSettings
import io.github.mr3zee.artlibrary.library.sharing.SharingSwitches
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertEquals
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
        val account = Uuid.random()
        val item = Uuid.random()
        val sql = """
            INSERT INTO account VALUES ('$account', 'ann', 'Ann', 'x', 'ADMINISTRATOR', 7, now());
            INSERT INTO shelf VALUES ('${Uuid.random()}', '$account', 'S', 0);
            INSERT INTO item VALUES ('$item', '$account', '${Uuid.random()}', NULL, 0, NULL, NULL, NULL, now());
        """.trimIndent()
        execute(config, sql)

        ServiceDatabase.open("library", config).use { database ->
            val sharing = Sharing(database, BOOKS_ONLY)
            val switches = SharingSwitches(showRatings = true, showDates = true, showReviews = true, showWishlist = true)
            assertEquals(SharingSettings(switches, isReviewed = false, reviewCount = 0, hasFriendsLetter = true), sharing.settings("$account"))
            val snapshot = sharing.sharedOutline("$account", Wing.BOOKS)
            assertEquals(0, snapshot.sharingCounter)
            assertEquals(1, snapshot.content.cartItemCount)
            assertEquals(listOf(item), sharing.sharedItems("$account", Wing.BOOKS, null, null).content?.items?.map { it.id })
            val library = Libraries(database, Clock.System, instanceWings = BOOKS_ONLY).get("$account", Wing.BOOKS)
            assertEquals(7, library.revision)
            assertEquals(listOf(false), library.items.map { it.hidden })

            // The user saves the switches first, and puts the letter away later. Friends see no change.
            assertTrue(sharing.updateSettings("$account", switches).hasFriendsLetter)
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
}
