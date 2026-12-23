package io.github.mr3zee.artlibrary.common

import org.junit.jupiter.api.RepeatedTest
import java.sql.DriverManager
import java.sql.SQLException
import kotlin.test.assertFailsWith

class DropTestDatabasesTest {
    private val ofInstance = TestPostgres.createDatabase()

    /** The second run sees the databases of the first one. */
    @RepeatedTest(2)
    fun onlyTheDatabaseOfTheClassOutlivesATest() {
        connect(ofClass)
        for (database in ofEarlierTests) assertFailsWith<SQLException>(database.jdbcUrl) { connect(database) }

        val copy = TestPostgres.copyOf(ofInstance)
        connect(copy)
        ofEarlierTests += listOf(ofInstance, copy)
    }

    private fun connect(database: DatabaseConfig) = DriverManager.getConnection(database.jdbcUrl, database.user, database.password).close()

    private companion object {
        val ofClass = TestPostgres.createDatabase()
        val ofEarlierTests = mutableListOf<DatabaseConfig>()
    }
}
