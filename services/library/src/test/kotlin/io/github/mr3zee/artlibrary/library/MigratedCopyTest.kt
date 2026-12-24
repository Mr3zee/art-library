package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals

/** Most tests start with a copy of a migrated database. The copy must be the same as the database of a new instance. */
class MigratedCopyTest {
    @Test
    fun aCopyIsTheSameAsANewDatabase() {
        val new = TestPostgres.createDatabase().also { ServiceDatabase.open("library", it).close() }
        val copy = TestPostgres.createDatabase("library")
        val expected = new.describe()
        assertContains(expected, "account")
        assertEquals(expected, copy.describe())
    }

    @Test
    fun aCopyHasNoDataOfAnotherTest() {
        val first = TestPostgres.createDatabase("library")
        first.query("INSERT INTO account VALUES (gen_random_uuid(), 'ann', 'Ann', 'x', 'MEMBER', 0, now()) RETURNING user_name")
        assertEquals("0", TestPostgres.createDatabase("library").query("SELECT count(*) FROM account"))
    }

    /** The tables and the other relations with their owners, the columns, the constraints, the functions, the indexes, and the migrations. */
    private fun DatabaseConfig.describe(): String = listOf(
        "SELECT relname, relkind, pg_get_userbyid(relowner) = current_user FROM pg_class WHERE relnamespace = 'public'::regnamespace ORDER BY 1, 2",
        "SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2",
        "SELECT conrelid::regclass, conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1::text, 2",
        "SELECT proname, pg_get_userbyid(proowner) = current_user, prosrc FROM pg_proc WHERE pronamespace = 'public'::regnamespace ORDER BY 1, 3",
        "SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1",
        "SELECT version, checksum, success FROM flyway_schema_history ORDER BY installed_rank",
    ).joinToString("\n") { sql -> query("SELECT string_agg(r::text, E'\\n') FROM ($sql) r").orEmpty() }

    private fun DatabaseConfig.query(sql: String): String? = DriverManager.getConnection(jdbcUrl, user, password).use { connection ->
        connection.createStatement().executeQuery(sql).use { rows -> if (rows.next()) rows.getString(1) else null }
    }
}
