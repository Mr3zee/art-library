package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.common.TestPostgres
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds
import kotlin.time.measureTime

class CatalogDatabaseTest {
    @Test
    fun runsMigrationsOnce() = runBlocking {
        val config = TestPostgres.createDatabase()

        repeat(2) {
            ServiceDatabase.open("catalog", config).use { database ->
                val versions = database.query {
                    exec("SELECT version FROM flyway_schema_history WHERE success ORDER BY installed_rank") { rows ->
                        buildList { while (rows.next()) add(rows.getString(1)) }
                    }.orEmpty()
                }
                assertEquals(versions.distinct(), versions)
                assertEquals("1", versions.first())
            }
        }
    }

    @Test
    fun isAvailableWhenAllConnectionsAreBusy() = runBlocking {
        ServiceDatabase.open("catalog", TestPostgres.createDatabase()).use { database ->
            val busy = List(20) { launch { database.query { exec("SELECT pg_sleep(2)") } } }
            delay(500)
            val time = measureTime { assertTrue(database.isAvailable()) }
            assertTrue(time < 1.seconds, "$time")
            assertTrue(busy.none { it.isCompleted })
            busy.forEach { it.cancelAndJoin() }
        }
    }

    @Test
    fun reportsUnreachableDatabase() {
        val config = DatabaseConfig("jdbc:postgresql://localhost:1/catalog", "catalog", "secret")

        val exception = assertFailsWith<StartupException> { ServiceDatabase.open("catalog", config) }
        assertContains(exception.message.orEmpty(), "jdbc:postgresql://localhost:1/catalog")
        assertContains(exception.message.orEmpty(), "CATALOG_DB_URL")
    }

    @Test
    fun reportsWrongPassword() {
        val config = TestPostgres.createDatabase().copy(password = "wrong")

        val exception = assertFailsWith<StartupException> { ServiceDatabase.open("catalog", config) }
        assertContains(exception.message.orEmpty(), "password authentication failed")
    }
}
