package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import org.flywaydb.core.Flyway
import java.sql.DriverManager
import java.sql.SQLException
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

/** The tables of `V6__films_series_games.sql`. */
class RecordDatabaseTest {
    private fun DatabaseConfig.execute(sql: String) = DriverManager.getConnection(jdbcUrl, user, password).use { connection ->
        connection.createStatement().use { it.execute(sql) }
    }

    /** All rows of the table as text. */
    private fun DatabaseConfig.rows(table: String): List<String> = DriverManager.getConnection(jdbcUrl, user, password).use { connection ->
        connection.createStatement().executeQuery("SELECT t::text FROM $table t ORDER BY 1").use { rows ->
            buildList { while (rows.next()) add(rows.getString(1)) }
        }
    }

    @Test
    fun migrationChangesNothingOfTheBooks() {
        val config = TestPostgres.createDatabase()
        Flyway.configure().dataSource(config.jdbcUrl, config.user, config.password)
            .locations("classpath:db/catalog").target("5").load().migrate()
        val (work, source, manual, batch) = List(4) { UUID.randomUUID() }
        config.execute(
            """
            INSERT INTO cover (key, content_type, width, height, dominant_colors) VALUES ('c1', 'image/png', 10, 20, '{#aabbcc}');
            INSERT INTO work (id, source, source_key, title, authors) VALUES ('$work', 'OPEN_LIBRARY', 'OL1W', 'Book', '{Ann}');
            INSERT INTO edition (id, work_id, source, source_key, created_by_account_id, title, authors, cover_key) VALUES
                ('$source', '$work', 'OPEN_LIBRARY', 'OL1M', NULL, 'Book', '{Ann}', 'c1'),
                ('$manual', '$work', 'MANUAL', '$manual', 'ann', 'Mine', '{}', NULL);
            INSERT INTO edition_isbn (isbn13, edition_id) VALUES ('9780140328721', '$source');
            INSERT INTO edition_alias (source, source_key, edition_id) VALUES ('OPEN_LIBRARY', 'OL2M', '$source');
            INSERT INTO isbn_batch (id, account_id, created_at) VALUES ('$batch', 'ann', now());
            INSERT INTO cover_upload (account_id, cover_key) VALUES ('ann', 'c1');
            INSERT INTO deleted_account VALUES ('bob', now());
            """,
        )
        val tables = listOf("cover", "work", "edition", "edition_isbn", "edition_alias", "isbn_batch", "cover_upload", "deleted_account")
        val before = tables.associateWith { config.rows(it) }
        assertTrue(before.values.none { it.isEmpty() })
        ServiceDatabase.open("catalog", config).close()
        assertEquals(before, tables.associateWith { config.rows(it) })
        assertEquals(emptyList(), config.rows("record"))
    }

    @Test
    fun tablesRefuseWrongRows() {
        val config = TestPostgres.createDatabase("catalog")
        val (film, series, game, other) = List(4) { UUID.randomUUID() }
        fun record(id: UUID, kind: String, source: String = "demo", key: String = "$id", account: String = "NULL", more: Pair<String, String>? = null) =
            "INSERT INTO record (id, created_at, updated_at, kind, source, source_key, created_by_account_id, search_text${more?.let { ", ${it.first}" }.orEmpty()}) " +
                "VALUES ('$id', now(), now(), '$kind', '$source', '$key', $account, 'x'${more?.let { ", ${it.second}" }.orEmpty()})"
        config.execute(record(film, "FILM", key = "1"))
        // One database can use the same key for a film and for a series.
        config.execute(record(series, "SERIES", key = "1"))
        config.execute(record(game, "GAME"))
        config.execute("INSERT INTO record_identifier VALUES ('FILM', 'imdb', 'tt1', '$film'), ('FILM', 'imdb', 'tt2', '$film')")
        config.execute("INSERT INTO game_edition (record_id, position, platform, case_family) VALUES ('$game', 0, 'PC', 'BIG_BOX')")
        for (wrong in listOf(
            record(other, "BOOK"),
            record(other, "FILM", key = "1"),
            record(other, "FILM", source = "MANUAL"),
            record(other, "FILM", account = "'ann'"),
            record(other, "GAME", more = "runtime_minutes" to "1"),
            record(other, "FILM", source = "MANUAL", account = "'ann'", more = "source_cover_url" to "'https://example.org'"),
            "INSERT INTO record_identifier VALUES ('FILM', 'imdb', 'tt1', '$film')",
            "INSERT INTO record_identifier VALUES ('SERIES', 'imdb', 'tt3', '$film')",
            "INSERT INTO record_identifier VALUES ('FILM', 'IMDb', 'tt3', '$film')",
            "INSERT INTO record_credit VALUES ('$film', 'FILM', 'DEVELOPER', 0, 'A')",
            "INSERT INTO record_credit VALUES ('$film', 'GAME', 'DEVELOPER', 0, 'A')",
            "INSERT INTO season (record_id, number) VALUES ('$film', 1)",
            "INSERT INTO game_part (record_id, position, part_kind, name) VALUES ('$series', 0, 'DLC', 'A')",
            "INSERT INTO game_edition (record_id, position, platform, case_family) VALUES ('$film', 0, 'PC', 'BIG_BOX')",
            "INSERT INTO game_edition (record_id, position, platform, case_family) VALUES ('$game', 1, 'PC', 'BIG_BOX')",
            "INSERT INTO game_edition VALUES ('$game', 'GAME', 1, 'PC', 'DIGITAL', 'Amiga', 'AMI')",
            "INSERT INTO game_edition VALUES ('$game', 'GAME', 1, 'OTHER', 'DIGITAL', 'Amiga', NULL)",
            "INSERT INTO game_edition VALUES ('$game', 'GAME', 1, 'OTHER', 'DIGITAL', 'Amiga', 'AMIG')",
        )) assertFailsWith<SQLException>(wrong) { config.execute(wrong) }
        config.execute("INSERT INTO season (record_id, number) VALUES ('$series', 1)")
        config.execute("INSERT INTO record_credit VALUES ('$film', 'FILM', 'DIRECTOR', 0, 'A')")
    }
}
