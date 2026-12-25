package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.account.Administration
import io.github.mr3zee.artlibrary.library.collection.Libraries
import io.github.mr3zee.artlibrary.library.collection.Opinion
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Clock
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import org.flywaydb.core.Flyway

class AdministrationMigrationTest {
    /** A database of the release before: with the opinions of V7, an invite, and a session. */
    @Test
    fun existingAccountsAreOnAndHaveNoLink() = runBlocking {
        val config = TestPostgres.createDatabase()
        Flyway.configure().dataSource(config.jdbcUrl, config.user, config.password)
            .locations("classpath:db/library").target("7").load().migrate()
        val (ann, bob, item) = List(3) { Uuid.random() }
        val sql = """
            INSERT INTO account (id, user_name, display_name, password_hash, role, created_at) VALUES
                ('$ann', 'ann', 'Ann', 'x', 'ADMINISTRATOR', now()), ('$bob', 'bob', 'Bob', 'x', 'MEMBER', now() + interval '1 second');
            INSERT INTO shelf VALUES ('${Uuid.random()}', '$bob', 'S', 0);
            INSERT INTO item (id, account_id, edition_id, shelf_id, position, built_in_status, added_at, opinion_rating_quarters, opinion_review)
                SELECT '$item', '$bob', gen_random_uuid(), id, 0, 'DROPPED', now(), 16, 'Slow' FROM shelf;
            INSERT INTO invite VALUES (sha256('a'), now() + interval '1 day');
            INSERT INTO session VALUES (sha256('b'), '$bob', now() + interval '1 day');
        """.trimIndent()
        fun <T> connect(block: (java.sql.Statement) -> T): T =
            DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { it.createStatement().use(block) }
        fun count(rows: String): Int = connect { it.executeQuery("SELECT count(*) FROM $rows").use { row -> row.next(); row.getInt(1) } }
        connect { it.execute(sql) }

        ServiceDatabase.open("library", config).use { database ->
            val administration = Administration(database, forget = {}, Clock.System)
            val list = administration.list("$ann")
            assertEquals(listOf("ann" to false, "bob" to false), list.accounts.map { it.userName to it.isOff })
            assertEquals(listOf(null, null), list.accounts.map { it.passwordLinkExpiresAt })
            assertEquals(2, count("account WHERE password_link_used_at IS NULL AND last_password_link_use_at IS NULL"))
            assertEquals(1, count("invite WHERE created_by IS NULL"))
            assertEquals(Opinion(16, "Slow"), Libraries(database, Clock.System, instanceWings = BOOKS_ONLY).get("$bob", Wing.BOOKS).items.single().opinion)

            administration.createPasswordLink("$ann", "$bob")
            administration.setOff("$ann", "$bob", isOff = true)
            administration.delete("$ann", "$bob")
            assertEquals(0, count("item") + count("session") + count("password_link"))
        }
    }
}
