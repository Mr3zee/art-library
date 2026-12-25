package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.collection.Libraries
import io.github.mr3zee.artlibrary.library.collection.ReadValues
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Clock
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import org.flywaydb.core.Flyway

class DateMigrationTest {
    @Test
    fun existingReadsKeepTheirDatesAndCanLoseThem() = runBlocking {
        val config = TestPostgres.createDatabase()
        Flyway.configure().dataSource(config.jdbcUrl, config.user, config.password)
            .locations("classpath:db/library").target("4").load().migrate()
        val account = Uuid.random()
        val item = Uuid.random()
        val shelf = Uuid.random()
        val dates = listOf("2020-03", "2019", "2020-03-14", "2020-03")
        val reads = dates.withIndex().joinToString { (index, date) -> "('${Uuid.random()}', '$item', '$date', ${index + 4}, 'Review $index')" }
        val sql = """
            INSERT INTO account VALUES ('$account', 'ann', 'Ann', 'x', 'ADMINISTRATOR', 7, now());
            INSERT INTO shelf VALUES ('$shelf', '$account', 'S', 0);
            INSERT INTO item VALUES ('$item', '$account', '${Uuid.random()}', '$shelf', 0, 'READ', NULL, NULL, now());
            INSERT INTO read (id, item_id, date, rating_quarters, review) VALUES $reads;
        """.trimIndent()
        DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
            connection.createStatement().use { it.execute(sql) }
        }

        ServiceDatabase.open("library", config).use { database ->
            val libraries = Libraries(database, Clock.System, instanceWings = BOOKS_ONLY)
            suspend fun saved() = libraries.get("$account", Wing.BOOKS).items.single().reads
            val before = saved()
            assertEquals(listOf(2, 3, 0, 1).map { Triple(dates[it], it + 4, "Review $it") }, before.map { Triple(it.date, it.ratingQuarters, it.review) })

            val newest = before.first()
            val shown = ReadValues(newest.date, newest.ratingQuarters, newest.review)
            libraries.updateRead("$account", "${newest.id}", shown.copy(date = null), shown)
            assertEquals(before.drop(1) + newest.copy(date = null), saved())
        }
    }
}
