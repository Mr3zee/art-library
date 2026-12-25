package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.collection.Libraries
import io.github.mr3zee.artlibrary.library.collection.Opinion
import io.github.mr3zee.artlibrary.library.collection.Place
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.time.Clock
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import org.flywaydb.core.Flyway

class PrivateNotesMigrationTest {
    @Test
    fun existingItemsHaveNoPrivateNotesAndCanGetThem() = runBlocking {
        val config = TestPostgres.createDatabase()
        Flyway.configure().dataSource(config.jdbcUrl, config.user, config.password)
            .locations("classpath:db/library").target("7").load().migrate()
        val account = Uuid.random()
        val shelf = Uuid.random()
        val (onShelf, onCart, read) = List(3) { Uuid.random() }
        val sql = """
            INSERT INTO account VALUES ('$account', 'ann', 'Ann', 'x', 'ADMINISTRATOR', 7, now());
            INSERT INTO shelf VALUES ('$shelf', '$account', 'S', 0);
            INSERT INTO item VALUES ('$onShelf', '$account', '${Uuid.random()}', '$shelf', 0, 'DROPPED', NULL, NULL, now());
            INSERT INTO item VALUES ('$onCart', '$account', '${Uuid.random()}', NULL, 0, NULL, NULL, NULL, now());
            INSERT INTO read (id, item_id, date, rating_quarters, review) VALUES ('$read', '$onShelf', NULL, 35, 'Good');
            UPDATE item SET opinion_rating_quarters = 16, opinion_review = 'Slow' WHERE id = '$onShelf';
        """.trimIndent()
        DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
            connection.createStatement().use { it.execute(sql) }
        }

        ServiceDatabase.open("library", config).use { database ->
            val libraries = Libraries(database, Clock.System, instanceWings = BOOKS_ONLY)
            suspend fun items() = libraries.get("$account", Wing.BOOKS).items.associateBy { it.id }
            val before = items()
            assertEquals(setOf(onShelf, onCart), before.keys)
            for (item in before.values) assertNull(item.privateNotes)
            assertEquals(Place.Cart, before.getValue(onCart).place)
            assertEquals(35 to "Good", before.getValue(onShelf).experiences.single().values.let { it.ratingQuarters to it.review })
            assertEquals(Opinion(16, "Slow"), before.getValue(onShelf).opinion)

            for (item in before.keys) libraries.setPrivateNotes("$account", "$item", season = null, "Notes of $item", shown = null)
            assertEquals(before.mapValues { (id, item) -> item.copy(privateNotes = "Notes of $id") }, items())
        }
    }
}
