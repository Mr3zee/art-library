package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.collection.Libraries
import io.github.mr3zee.artlibrary.library.collection.OldPlace
import io.github.mr3zee.artlibrary.library.collection.Opinion
import io.github.mr3zee.artlibrary.library.collection.Place
import io.github.mr3zee.artlibrary.common.TestPostgres
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Clock
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import org.flywaydb.core.Flyway

class CrateMigrationTest {
    /** The database has items on the shelves of a version before the crate. */
    @Test
    fun existingItemsStayAndCanGoIntoTheCrate() = runBlocking {
        val config = TestPostgres.createDatabase()
        Flyway.configure().dataSource(config.jdbcUrl, config.user, config.password)
            .locations("classpath:db/library").target("9").load().migrate()
        val (account, first, second, status) = List(4) { Uuid.random() }
        val items = List(6) { Uuid.random() }
        val sql = """
            INSERT INTO account VALUES ('$account', 'ann', 'Ann', 'x', 'ADMINISTRATOR', 7, now());
            INSERT INTO shelf VALUES ('$first', '$account', 'First', 0), ('$second', '$account', 'Second', 1);
            INSERT INTO custom_status (id, account_id, name, color) VALUES ('$status', '$account', 'Lent', '#aabbcc');
            INSERT INTO item (id, account_id, edition_id, shelf_id, position, built_in_status, custom_status_id, format, added_at, hidden) VALUES
                ('${items[0]}', '$account', '${Uuid.random()}', '$first', 0, 'DROPPED', NULL, NULL, now(), false),
                ('${items[1]}', '$account', '${Uuid.random()}', '$first', 1, NULL, '$status', 'EBOOK', now(), false),
                ('${items[2]}', '$account', '${Uuid.random()}', '$second', 0, 'READ', NULL, 'PAPER', now(), true),
                ('${items[3]}', '$account', '${Uuid.random()}', '$second', 1, 'UNREAD', NULL, NULL, now(), false),
                ('${items[4]}', '$account', '${Uuid.random()}', '$second', 2, 'UNREAD', NULL, 'AUDIOBOOK', now(), true),
                ('${items[5]}', '$account', '${Uuid.random()}', '$second', 3, 'UNREAD', NULL, NULL, now(), false);
            INSERT INTO read (id, item_id, date, rating_quarters, review) VALUES
                ('${Uuid.random()}', '${items[2]}', NULL, 35, 'Good'), ('${Uuid.random()}', '${items[2]}', '2020-03', NULL, NULL);
            UPDATE item SET opinion_rating_quarters = 16, opinion_review = 'Slow' WHERE id = '${items[0]}';
            INSERT INTO private_notes VALUES ('${items[0]}', 'Mine'), ('${items[3]}', 'Wish');
        """.trimIndent()
        DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
            connection.createStatement().use { it.execute(sql) }
        }

        ServiceDatabase.open("library", config).use { database ->
            val libraries = Libraries(database, Clock.System, instanceWings = BOOKS_ONLY)
            val before = libraries.get("$account", Wing.BOOKS)
            assertEquals(emptyList(), before.crate)
            assertEquals(listOf(items.slice(0..1), items.slice(2..5)), before.shelves.map { it.itemIds })
            val stored = before.items.associateBy { it.id }
            assertEquals(items.toSet(), stored.keys)
            for (item in stored.values) assertEquals(null, item.cratedFrom)
            assertEquals(Opinion(16, "Slow") to "Mine", stored.getValue(items[0]).let { it.opinion to it.privateNotes })
            assertEquals(ItemStatus.Custom("$status") to BookFormat.EBOOK, stored.getValue(items[1]).let { it.status to it.format })
            assertEquals(listOf(null to 35, "2020-03" to null).reversed(), stored.getValue(items[2]).experiences.map { it.values.date to it.values.ratingQuarters })
            assertEquals(ItemStatus.BuiltIn(BuiltInStatus.FINISHED) to true, stored.getValue(items[2]).let { it.status to it.hidden })

            for ((index, item) in items.withIndex()) libraries.putInCrate("$account", "$item", items.take(index).map { "$it" })
            val crate = libraries.get("$account", Wing.BOOKS).crate
            val places = listOf(
                Place.OnShelf(first) to 0, Place.OnShelf(first) to 0, Place.OnShelf(second) to 0,
                Place.OnShelf(second) to 0, Place.OnShelf(second) to 0, Place.OnShelf(second) to 0,
            )
            val expected = items.zip(places) { id, (place, index) ->
                stored.getValue(id).copy(place = Place.Crate, cratedFrom = OldPlace(place, index))
            }
            assertEquals(expected, crate)
        }
    }
}
