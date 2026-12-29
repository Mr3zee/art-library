package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.federation.peers.PeerStore
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition
import java.sql.DriverManager
import kotlin.io.path.createTempDirectory
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.time.Instant
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import org.flywaydb.core.Flyway

/** V3 and V8 on a database of the release before V3, with friends on other instances. */
class PeerMigrationTest {
    private val config = TestPostgres.createDatabase()

    private fun InstancePublicKey.sql() = "'\\x${toByteArray().toHexString()}'"

    private fun migrateToV2(sql: String) {
        Flyway.configure().dataSource(config.jdbcUrl, config.user, config.password)
            .locations("classpath:db/federation").target("2").load().migrate()
        DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
            connection.createStatement().use { it.execute(sql) }
        }
    }

    @Test
    fun keepsTheEndpointsOfEachKey() = runBlocking {
        val (pinned, offered) = List(2) { InstanceKey.generate().publicKey }
        migrateToV2(
            """
            INSERT INTO peer (domain, pinned_key, endpoints, endpoint_checks, load_at, loaded_at, last_error, last_error_day) VALUES
                ('b.example', ${pinned.sql()}, 'b.example:443 books.b.example:8443', 2, now(), '2026-12-23T10:00:00Z', 'NO_DOCUMENT', '2026-12-22'),
                ('new.example', NULL, '', NULL, now(), NULL, NULL, NULL);
            INSERT INTO peer (domain, pinned_key, offered_key, offered_older_keys, endpoints, load_at)
                VALUES ('c.example', ${pinned.sql()}, ${offered.sql()}, '', 'c.example:443', now());
            """,
        )
        ServiceDatabase.open("federation", config).use { database ->
            val (b, c, new) = database.query { listOf("b.example", "c.example", "new.example").map { assertNotNull(PeerStore.get(domain(it))) } }
            assertEquals(listOf("b.example:443", "books.b.example:8443"), b.endpoints.map { "${it.host}:${it.port}" })
            assertEquals(pinned, b.keys?.current)
            assertNull(b.pinEndpoints.version)
            assertEquals(Instant.parse("2026-12-23T10:00:00Z"), b.keys?.currentSince)
            assertEquals("2026-12-22", b.lastError?.since.toString())
            // These endpoints belong to the offered key. So no call for the trusted key goes to them.
            assertEquals(emptyList(), c.pinEndpoints.list)
            assertEquals(listOf("c.example"), c.offeredEndpoints.list.map { "${it.host}" })
            assertEquals(pinned, c.keys?.pin?.key)
            assertEquals(offered, c.keys?.offered?.key)
            assertEquals(emptyList(), new.endpoints)
        }
    }

    /** The friends of the old release visit each other after the update, before any load of a document. */
    @Test
    fun aFriendshipOfTheOldReleaseStillWorks() = twoInstances {
        befriend()
        kim.owner.setBooks { listOf(FakeBook()) }
        val keyFile = createTempDirectory("migration-test").resolve("instance.key")
        val ownKey = TestFederation("a.example", clock = clock, keyFile = keyFile).use { it.key }
        network.keys["a.example"] = b.contact.peers.key(domain("a.example"), a.key.id).let { a.contact.keys.current }
        val friendship = a.friendshipId("kim@b.example")
        migrateToV2(
            """
            INSERT INTO instance (domain, mode) VALUES ('a.example', 'OPEN');
            INSERT INTO instance_key (public_key, state) VALUES (${ownKey.sql()}, 'CURRENT');
            INSERT INTO peer (domain, pinned_key, endpoints, load_at)
                VALUES ('b.example', ${b.key.sql()}, 'books.b.example:443', '${clock.now()}'::timestamptz + interval '1 day');
            INSERT INTO friendship (id, friendship_id, account_id, friend_user_name, friend_domain, display_name, state, is_own_request,
                is_canceled, started_at, friend_key)
            VALUES ('${Uuid.random()}', '$friendship', '${ann.owner.id}', 'kim', 'b.example', 'KIM', 'ACTIVE', true, false, '${clock.now()}', ${b.key.sql()});
            """,
        )
        TestFederation("a.example", clock = clock, network = network, database = config, keyFile = keyFile, library = a.library).use { updated ->
            val visitor = Person(updated, ann.owner)
            assertEquals(FriendCondition.OPEN, visitor.view().friends.single().condition)
            val loads = network.loads.size
            assertEquals(1, visitor.visit(visitor.friendId("kim")).items().size)
            assertEquals(listOf("books.b.example:443"), network.calls.last { it.request is ReadSharedLibraryRequest }.endpoints)
            assertEquals(loads, network.loads.size)
        }
    }
}
