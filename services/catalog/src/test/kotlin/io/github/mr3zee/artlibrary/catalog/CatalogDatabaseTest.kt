package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.common.TestPostgres
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class CatalogDatabaseTest {
    private fun ServiceDatabase.appliedVersions(): List<String> = transaction(exposed) {
        exec("SELECT version FROM flyway_schema_history WHERE success ORDER BY installed_rank") { rows ->
            buildList { while (rows.next()) add(rows.getString(1)) }
        }.orEmpty()
    }

    @Test
    fun runsMigrationsOnce() {
        val config = TestPostgres.createDatabase("migrations")

        repeat(2) {
            ServiceDatabase.open("catalog", config).use { assertEquals("1", it.appliedVersions().first()) }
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
        val config = TestPostgres.createDatabase("wrong_password").copy(password = "wrong")

        val exception = assertFailsWith<StartupException> { ServiceDatabase.open("catalog", config) }
        assertContains(exception.message.orEmpty(), "password authentication failed")
    }
}
