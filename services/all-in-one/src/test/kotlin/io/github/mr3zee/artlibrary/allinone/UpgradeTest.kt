package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.catalog.CatalogConfig
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.federation.FederationConfig
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.library.LibraryConfig
import io.github.mr3zee.artlibrary.sync.SyncConfig
import io.opentelemetry.api.OpenTelemetry
import java.sql.Connection
import java.sql.DriverManager
import kotlin.io.path.createTempDirectory
import kotlin.io.path.exists
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import org.flywaydb.core.Flyway
import io.github.mr3zee.artlibrary.federation.instance.FederationMode as FirstMode

/** An instance of milestone 1, with accounts and books, gets the version with friends. */
class UpgradeTest {
    private val library = TestPostgres.createDatabase()
    private val catalog = TestPostgres.createDatabase()

    /** The administrator creates it in one step of the upgrade. */
    private val federation = TestPostgres.createDatabase()
    private val directory = createTempDirectory("upgrade-test")
    private val keyFile = directory.resolve("instance.key")

    private fun <T> DatabaseConfig.connect(use: (Connection) -> T): T = DriverManager.getConnection(jdbcUrl, user, password).use(use)

    private fun DatabaseConfig.read(sql: String): List<String> = connect { connection ->
        connection.createStatement().executeQuery(sql).use { rows -> buildList { while (rows.next()) add(rows.getString(1).orEmpty()) } }
    }

    private fun DatabaseConfig.migrate(service: String, version: String) {
        Flyway.configure().dataSource(jdbcUrl, user, password).locations("classpath:db/$service").target(version).load().migrate()
    }

    /** The old columns of each table. A new version can add columns. */
    private fun DatabaseConfig.columns(): Map<String, String> = read(
        "SELECT table_name || ':' || string_agg(quote_ident(column_name), ',' ORDER BY ordinal_position) FROM information_schema.columns " +
            "WHERE table_schema = 'public' AND table_name <> 'flyway_schema_history' GROUP BY table_name",
    ).associate { it.substringBefore(':') to it.substringAfter(':') }

    private fun DatabaseConfig.rows(columns: Map<String, String>): Map<String, List<String>> =
        columns.mapValues { (table, names) -> read("SELECT (x.*)::text FROM (SELECT $names FROM $table) x").sorted() }

    private fun <T> run(
        domain: String?, federationDatabase: DatabaseConfig = federation, libraryDatabase: DatabaseConfig = library,
        firstMode: FirstMode? = null, test: suspend (GatewayClient) -> T,
    ): T {
        fun grpc(database: DatabaseConfig) = GrpcServiceConfig(LOOPBACK, port = 0, database)
        val config = AllInOneConfig(
            CatalogConfig(grpc(catalog), directory.resolve("covers")), LibraryConfig(grpc(libraryDatabase)),
            FederationConfig(grpc(federationDatabase), domain = domain, keyFile = keyFile, externalPort = 0)
                .let { if (firstMode == null) it else it.copy(firstMode = firstMode) },
            // An instance of an older version has no imports.
            SyncConfig(grpc(TestPostgres.createDatabase())),
            GatewayConfig(LOOPBACK, port = 0, catalogAddress = "unused", libraryAddress = "unused"),
        )
        return AllInOne.start(config, OpenTelemetry.noop()).use { app ->
            GatewayClient("http://$LOOPBACK:${app.port}").use { client -> runBlocking { test(client) } }
        }
    }

    @Test
    fun keepsTheDataAndLeavesFederationOff() {
        val password = "a long password"
        val other = TestPostgres.createDatabase()
        run(domain = null, TestPostgres.createDatabase(), other) { it.auth.register(RegisterRequest("ann", password, "Ann")) }
        val hash = other.read("SELECT password_hash FROM account").single()
        catalog.migrate("catalog", "2")
        library.migrate("library", "2")
        val (account, member, shelf, work, edition) = List(5) { Uuid.random() }
        val (item, read) = List(2) { Uuid.random() }
        catalog.connect {
            it.createStatement().execute(
                """
                INSERT INTO work (id, source, source_key, title, authors) VALUES ('$work', 'OPEN_LIBRARY', '/works/1', 'Dune', '{Frank Herbert}');
                INSERT INTO edition (id, work_id, source, source_key, isbn13, title, authors)
                    VALUES ('$edition', '$work', 'OPEN_LIBRARY', '/books/1', '9780441013593', 'Dune', '{Frank Herbert}');
                """,
            )
        }
        library.connect {
            it.createStatement().execute(
                """
                INSERT INTO account VALUES ('$account', 'ann', 'Ann', '$hash', 'ADMINISTRATOR', 7, now()), ('$member', 'bob', 'Bob', '$hash', 'MEMBER', 1, now());
                INSERT INTO shelf VALUES ('$shelf', '$account', 'Shelf', 0), ('${Uuid.random()}', '$member', 'Shelf', 0);
                INSERT INTO item VALUES ('$item', '$account', '$edition', '$shelf', 0, 'READ', NULL, 'PAPER', now());
                INSERT INTO read (id, item_id, date, rating, review) VALUES ('$read', '$item', '2024-05', 9, 'Good');
                """,
            )
        }
        val (libraryColumns, catalogColumns) = library.columns() to catalog.columns()
        // V4 of `library` changes the unit of a rating, V14 moves the revision and renames the ID of the edition, V15 renames the statuses, and V16
        // renames the table of the reads. So these have their own check.
        fun without(table: String, vararg columns: String) =
            table to libraryColumns.getValue(table).split(",").minus(columns.toSet()).joinToString(",")
        val sameColumns = libraryColumns - "session" - "read" + without("account", "revision") + without("item", "edition_id", "built_in_status")
        fun data() = library.rows(sameColumns) + catalog.rows(catalogColumns)
        val before = data()

        run(domain = null) { client ->
            client.auth.login(LoginRequest("ann", password))
            assertEquals(before, data())
            assertEquals(listOf("$read $item BOOK 2024-05 36 Good"), library.read("SELECT concat_ws(' ', id, item_id, kind, date, rating_quarters, review) FROM experience"))
            assertEquals(listOf("FINISHED"), library.read("SELECT built_in_status FROM item"))
            assertEquals(listOf("1", "7"), library.read("SELECT revision FROM wing_state WHERE wing = 'BOOKS' ORDER BY revision"))
            assertEquals(listOf("$edition"), library.read("SELECT record_id FROM item WHERE kind = 'BOOK'"))
            assertEquals(listOf("$item"), client.library.getLibrary().shelves.single().itemIds)
            val settings = client.federation.getSettings()
            assertEquals(null to FederationMode.OFF, settings.domain to settings.mode)
            // The letter: one time, for each user of the old version.
            assertTrue(client.sharing.getSharing().friendsLetter)
            assertFalse(client.sharing.removeFriendsLetter().friendsLetter)
        }
        // No domain: no key, and nothing for other instances.
        assertFalse(keyFile.exists())
        assertEquals(listOf("0"), federation.read("SELECT count(*) FROM instance_key"))

        // The administrator sets only the domain. This prepares the instance and turns nothing on.
        val key = run(domain = "a.invalid") { client ->
            client.auth.login(LoginRequest("ann", password))
            assertFalse(client.sharing.getSharing().friendsLetter)
            val settings = client.federation.getSettings()
            assertEquals("a.invalid" to FederationMode.OFF, settings.domain to settings.mode)
            assertFalse(client.friends.getFriends().otherInstancesAllowed)
            checkNotNull(settings.key).also { assertFalse(it.backupConfirmed) }.id
        }
        assertTrue(keyFile.exists())
        // The mode is in the database now, so the variable changes nothing.
        run(domain = "a.invalid", firstMode = FirstMode.OPEN) { client ->
            client.auth.login(LoginRequest("bob", password))
            assertTrue(client.sharing.getSharing().friendsLetter)
            client.auth.login(LoginRequest("ann", password))
            val settings = client.federation.getSettings()
            assertEquals(key to FederationMode.OFF, settings.key?.id to settings.mode)
        }
        assertEquals(before, data())
    }
}

private operator fun <T> List<T>.component6(): T = this[5]
