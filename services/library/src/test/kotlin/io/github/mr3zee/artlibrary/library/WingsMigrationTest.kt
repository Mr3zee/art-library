package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.collection.Libraries
import io.github.mr3zee.artlibrary.library.collection.WingState
import io.github.mr3zee.artlibrary.library.sharing.Sharing
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Clock
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import org.flywaydb.core.Flyway

class WingsMigrationTest {
    /** The database has each thing that an account can have before the wings. */
    @Test
    fun everythingIsABookInTheWingOfBooks() = runBlocking {
        val config = TestPostgres.createDatabase()
        Flyway.configure().dataSource(config.jdbcUrl, config.user, config.password)
            .locations("classpath:db/library").target("13").load().migrate()
        val (account, other, first, second) = List(4) { Uuid.random() }
        val (status, old, cut, line) = List(4) { Uuid.random() }
        val items = List(5) { Uuid.random() }
        val editions = List(5) { Uuid.random() }
        val sql = """
            INSERT INTO account (id, user_name, display_name, password_hash, role, revision, created_at, sharing_counter) VALUES
                ('$account', 'ann', 'Ann', 'x', 'ADMINISTRATOR', 7, now(), 5), ('$other', 'bob', 'Bob', 'x', 'MEMBER', 0, now(), 0);
            INSERT INTO shelf VALUES ('$first', '$account', 'First', 0), ('$second', '$account', 'Second', 1), ('${Uuid.random()}', '$other', 'S', 0);
            INSERT INTO custom_status (id, account_id, name, color) VALUES ('$status', '$account', 'Lent', '#aabbcc');
            INSERT INTO item (id, account_id, edition_id, shelf_id, position, built_in_status, custom_status_id, format, added_at, hand_position) VALUES
                ('${items[0]}', '$account', '${editions[0]}', '$first', 0, 'DROPPED', NULL, NULL, now(), 1),
                ('${items[1]}', '$account', '${editions[1]}', '$first', 1, NULL, '$status', 'EBOOK', now(), 0),
                ('${items[2]}', '$account', '${editions[2]}', NULL, 0, NULL, NULL, 'PAPER', now(), NULL),
                ('${Uuid.random()}', '$other', '${editions[0]}', NULL, 0, NULL, NULL, NULL, now(), NULL);
            INSERT INTO item (id, account_id, edition_id, position, built_in_status, added_at, crated, crated_from_shelf_id, crated_from_position) VALUES
                ('${items[3]}', '$account', '${editions[3]}', 0, 'READ', now(), true, '$second', 0),
                ('${items[4]}', '$account', '${editions[4]}', 1, NULL, now(), true, NULL, 2);
            INSERT INTO crossed_out_line (id, item_id, kind, text) VALUES ('$line', '${items[0]}', 'NOTES', 'Old notes');
            INSERT INTO old_shelf (id, account_id, name, position) VALUES ('$old', '$account', 'Old', 1);
            INSERT INTO old_shelf_item VALUES ('$old', '${items[0]}', 0);
            INSERT INTO cut_status (id, account_id, name, color, status_sequence) VALUES ('$cut', '$account', 'Cut', '#ddeeff', 100);
            INSERT INTO cut_status_item VALUES ('${items[0]}', '$cut')
        """.trimIndent()
        DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
            connection.createStatement().use { it.execute(sql) }
        }

        ServiceDatabase.open("library", config).use { database ->
            val libraries = Libraries(database, Clock.System, instanceWings = BOOKS_ONLY)
            assertEquals(listOf(WingState(Wing.BOOKS, revision = 7, sharingCounter = 6, isShared = true)), libraries.wings("$account").opened)
            assertEquals(1, libraries.get("$other", Wing.BOOKS).items.size)
            val library = libraries.get("$account", Wing.BOOKS)
            assertEquals(Wing.BOOKS to 7L, library.wing to library.revision)
            assertEquals(listOf(items.take(2), emptyList()), library.shelves.map { it.itemIds })
            assertEquals(items.take(2).reversed(), library.shelves.first().handOrder)
            assertEquals(listOf(items[2]), library.cart)
            assertEquals(items.drop(3), library.crate.map { it.id })
            val all = (library.items + library.crate).associateBy { it.id }
            assertEquals(items.zip(editions).toMap(), all.mapValues { it.value.recordId })
            assertEquals(setOf<Pair<ItemKind, Uuid?>>(ItemKind.BOOK to null), all.values.map { it.kind to it.stackId }.toSet())
            assertEquals(ItemStatus.Custom("$status") to BookFormat.EBOOK, all.getValue(items[1]).let { it.status to it.format })
            assertEquals(listOf(line), all.getValue(items[0]).crossedOut.map { it.id })
            assertEquals(listOf(old to listOf(items[0])), library.oldShelves.map { it.id to it.itemIds })
            assertEquals(listOf(cut to listOf(items[0])), library.cutStatuses.map { it.id to it.itemIds })

            // Friends see the books after the owner confirmed "What friends see", and the ways back still work.
            val sharing = Sharing(database, BOOKS_ONLY)
            sharing.updateSettings("$account", sharing.settings("$account").switches)
            val snapshot = sharing.sharedOutline("$account", Wing.BOOKS, setOf(ItemKind.BOOK))
            assertEquals(7L to listOf(2, 0), snapshot.sharingCounter to snapshot.content.shelves.map { it.itemCount })
            libraries.restoreShelf("$account", "$old", index = null, expectedOldShelfIds = listOf("$old"))
            libraries.restoreCustomStatus("$account", "$cut", listOf("$cut"))
            val after = libraries.get("$account", Wing.BOOKS)
            assertEquals(listOf(items[0]), after.shelves.single { it.id == old }.itemIds)
            assertEquals(ItemStatus.Custom("$cut"), after.items.single { it.id == items[0] }.status)
        }
    }
}
