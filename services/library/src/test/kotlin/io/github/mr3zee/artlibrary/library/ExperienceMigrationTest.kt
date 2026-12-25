package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.collection.CrossedOutKind
import io.github.mr3zee.artlibrary.library.collection.CrossedOutLine
import io.github.mr3zee.artlibrary.library.collection.Experience
import io.github.mr3zee.artlibrary.library.collection.ExperienceValues
import io.github.mr3zee.artlibrary.library.collection.Item
import io.github.mr3zee.artlibrary.library.collection.Libraries
import io.github.mr3zee.artlibrary.library.collection.Opinion
import io.github.mr3zee.artlibrary.library.collection.Place
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Clock
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import org.flywaydb.core.Flyway

class ExperienceMigrationTest {
    /** The database has each thing that a book can have before the experiences, and a film from the step with the wings. */
    @Test
    fun eachRowKeepsItsValues() = runBlocking {
        val config = TestPostgres.createDatabase()
        Flyway.configure().dataSource(config.jdbcUrl, config.user, config.password)
            .locations("classpath:db/library").target("14").load().migrate()
        val (account, shelf, films, stack) = List(4) { Uuid.random() }
        val statuses = listOf("UNREAD", "READING", "READ", "POSTPONED", "DROPPED")
        val books = List(statuses.size) { Uuid.random() }
        val (wish, film, read, undated) = List(4) { Uuid.random() }
        val (watch, crossedRead, crossedOpinion, crossedNotes) = List(4) { Uuid.random() }
        val onShelf = books.withIndex().joinToString { (index, id) ->
            "('$id', '$account', 'BOOKS', 'BOOK', gen_random_uuid(), '$shelf', $index, '${statuses[index]}', now(), ${if (index < 2) "'$stack'" else "NULL"})"
        }
        val sql = """
            INSERT INTO account (id, user_name, display_name, password_hash, role, created_at) VALUES ('$account', 'ann', 'Ann', 'x', 'MEMBER', now());
            INSERT INTO wing_state (account_id, wing, position, revision, sharing_counter, is_shared) VALUES
                ('$account', 'BOOKS', 0, 7, 5, true), ('$account', 'VIDEO', 1, 3, 2, NULL);
            INSERT INTO shelf (id, account_id, wing, name, position) VALUES ('$shelf', '$account', 'BOOKS', 'S', 0), ('$films', '$account', 'VIDEO', 'S', 0);
            INSERT INTO item (id, account_id, wing, kind, record_id, shelf_id, position, built_in_status, added_at, stack_id) VALUES $onShelf,
                ('$film', '$account', 'VIDEO', 'FILM', gen_random_uuid(), '$films', 0, 'READ', now(), NULL),
                ('$wish', '$account', 'BOOKS', 'BOOK', gen_random_uuid(), NULL, 0, NULL, now(), NULL);
            UPDATE item SET opinion_rating_quarters = 16, opinion_review = 'Slow' WHERE id = '${books[1]}';
            INSERT INTO read (id, item_id, date, rating_quarters, review) VALUES
                ('$read', '${books[2]}', '2024-05', 35, 'Good'), ('$undated', '${books[2]}', NULL, NULL, NULL), ('$watch', '$film', '2020', 40, NULL);
            INSERT INTO private_notes VALUES ('${books[2]}', 'Mine'), ('$wish', 'Wish'), ('$film', 'Film');
            INSERT INTO crossed_out_line (id, item_id, kind, date, rating_quarters, text, read_sequence) VALUES
                ('$crossedRead', '${books[2]}', 'READ', '2024-05', 20, 'Old', 1000),
                ('$crossedOpinion', '${books[2]}', 'OPINION', NULL, 8, NULL, NULL),
                ('$crossedNotes', '${books[2]}', 'NOTES', NULL, NULL, 'Old notes', NULL)
        """.trimIndent()
        DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
            connection.createStatement().use { it.execute(sql) }
        }

        ServiceDatabase.open("library", config).use { database ->
            val libraries = Libraries(database, Clock.System, releasedWings = Wing.entries.toSet())
            val library = libraries.get("$account", Wing.BOOKS)
            val items = library.items.associateBy { it.id }
            assertEquals(7L to books, library.revision to library.shelves.single().itemIds)
            val expected = listOf(
                BuiltInStatus.NOT_STARTED, BuiltInStatus.IN_PROGRESS, BuiltInStatus.FINISHED, BuiltInStatus.POSTPONED, BuiltInStatus.DROPPED,
            )
            assertEquals(expected.map(ItemStatus::BuiltIn), books.map { items.getValue(it).status })
            assertEquals(listOf(stack, stack, null, null, null), books.map { items.getValue(it).stackId })
            assertEquals(Opinion(16, "Slow"), items.getValue(books[1]).opinion)
            // The complete item, so a new fact of a book has no value.
            val finished = items.getValue(books[2])
            assertEquals(
                Item(
                    id = books[2],
                    kind = ItemKind.BOOK,
                    recordId = finished.recordId,
                    place = Place.OnShelf(shelf),
                    status = ItemStatus.BuiltIn(BuiltInStatus.FINISHED),
                    format = null,
                    experiences = listOf(
                        Experience(read, season = null, ExperienceValues("2024-05", 35, "Good")),
                        Experience(undated, season = null, ExperienceValues(null, null, null)),
                    ),
                    addedAt = finished.addedAt,
                    hidden = false,
                    privateNotes = "Mine",
                    crossedOut = listOf(
                        // It is newer than the read with the same date.
                        CrossedOutLine(crossedRead, CrossedOutKind.EXPERIENCE, date = "2024-05", ratingQuarters = 20, text = "Old", experiencesAbove = 0),
                        CrossedOutLine(crossedNotes, CrossedOutKind.NOTES, text = "Old notes"),
                        CrossedOutLine(crossedOpinion, CrossedOutKind.OPINION, ratingQuarters = 8),
                    ),
                ),
                finished,
            )
            assertEquals("Wish" to null, items.getValue(wish).let { it.privateNotes to it.status })
            val video = libraries.get("$account", Wing.VIDEO).items.single()
            assertEquals(listOf(Experience(watch, null, ExperienceValues("2020", 40, null))) to "Film", video.experiences to video.privateNotes)

            // A new line gets a later place than the old read, and the crossed-out line comes back to its old place.
            val added = libraries.addExperience("$account", "${books[2]}", season = null, ExperienceValues("2024-05", null, null)).id
            libraries.restoreLine("$account", "$crossedRead")
            val after = libraries.get("$account", Wing.BOOKS).items.single { it.id == books[2] }.experiences
            assertEquals(listOf(added, read, undated), after.drop(1).map { it.id })
            assertEquals(ExperienceValues("2024-05", 20, "Old"), after.first().values)
        }
    }
}
