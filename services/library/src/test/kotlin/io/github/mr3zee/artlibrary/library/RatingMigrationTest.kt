package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.collection.Libraries
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Clock
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import org.flywaydb.core.Flyway

class RatingMigrationTest {
    @Test
    fun existingRatingsBecomeQuarters() = runBlocking {
        val config = TestPostgres.createDatabase()
        Flyway.configure().dataSource(config.jdbcUrl, config.user, config.password)
            .locations("classpath:db/library").target("3").load().migrate()
        val account = Uuid.random()
        val item = Uuid.random()
        val shelf = Uuid.random()
        val ratings = listOf(null) + (1..10)
        val reads = ratings.joinToString { "('${Uuid.random()}', '$item', '${2000 + (it ?: 0)}', $it, 'Review $it')" }
        val sql = """
            INSERT INTO account VALUES ('$account', 'ann', 'Ann', 'x', 'ADMINISTRATOR', 7, now());
            INSERT INTO shelf VALUES ('$shelf', '$account', 'S', 0);
            INSERT INTO item VALUES ('$item', '$account', '${Uuid.random()}', '$shelf', 0, 'READ', NULL, NULL, now());
            INSERT INTO read (id, item_id, date, rating, review) VALUES $reads;
        """.trimIndent()
        DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
            connection.createStatement().use { it.execute(sql) }
        }

        ServiceDatabase.open("library", config).use { database ->
            val saved = Libraries(database, Clock.System, instanceWings = BOOKS_ONLY).get("$account", Wing.BOOKS).items.single().experiences
            val expected = ratings.map { Triple("${2000 + (it ?: 0)}", it?.times(4), "Review $it") }
            assertEquals(expected.reversed(), saved.map { Triple(it.values.date, it.values.ratingQuarters, it.values.review) })
        }
    }
}
