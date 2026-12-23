package io.github.mr3zee.artlibrary.federation

import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.federation.instance.InstanceKeyException
import io.github.mr3zee.artlibrary.friends.v1.ConfirmKeyBackupRequest
import io.github.mr3zee.artlibrary.friends.v1.FinishKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentRequest
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.InstanceKey as InstanceKeyState
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.attribute.PosixFilePermissions
import java.sql.DriverManager
import java.util.Base64
import kotlin.io.path.createDirectories
import kotlin.io.path.createTempDirectory
import kotlin.io.path.exists
import kotlin.io.path.listDirectoryEntries
import kotlin.io.path.name
import kotlin.io.path.readBytes
import kotlin.io.path.writeBytes
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import org.flywaydb.core.Flyway
import org.slf4j.LoggerFactory

/** Each case of the table "Restore" in `docs/backup.md`: the database and the key files come from different times. */
class RestoreTest {
    private val network = TestNetwork()
    private val directory: Path = createTempDirectory("restore-test")

    /** The state of one instance at one time. */
    private class Backup(val database: DatabaseConfig, val files: Map<String, ByteArray>) {
        fun with(files: Map<String, ByteArray>) = Backup(database, files)
    }

    private inner class Server(var database: DatabaseConfig = TestPostgres.createDatabase()) {
        val keyFile: Path = directory.resolve("${counter++}").resolve("instance.key")
        val files get() = if (keyFile.parent.exists()) keyFile.parent.listDirectoryEntries().associate { it.name to it.readBytes() } else emptyMap()

        fun <T> run(test: suspend TestFederation.() -> T): T =
            TestFederation("a.example", database = database, keyFile = keyFile, network = network)
                .use { runBlocking { it.test() } }
                // Nobody has its document now.
                .also { network.instances.clear() }

        fun failToStart(): String = assertFailsWith<InstanceKeyException> { run {} }.message.orEmpty()

        fun backUp() = Backup(TestPostgres.copyOf(database), files)

        private fun <T> connect(use: (java.sql.Connection) -> T): T = DriverManager.getConnection(database.jdbcUrl, database.user, database.password).use(use)

        fun write(sql: String) = connect { connection -> connection.createStatement().use { it.execute(sql) } }

        fun sql(query: String): List<String?> = connect { connection ->
            connection.createStatement().executeQuery(query).use { rows -> buildList { while (rows.next()) add(rows.getString(1)) } }
        }

        fun migrate(version: String) {
            Flyway.configure().dataSource(database.jdbcUrl, database.user, database.password)
                .locations("classpath:db/federation").target(version).load().migrate()
        }

        /** Runs a command as the administrator does. Returns the exit code and the output. */
        fun command(vararg args: String): Pair<Int, String> {
            val lines = mutableListOf<String>()
            val config = FederationConfig(GrpcServiceConfig(LOOPBACK, port = 0, database), domain = "a.example", keyFile = keyFile)
            val code = runKeyCommand(args.toList(), { config }, { lines += it }) { _, _ -> network.of("a.example") }
            return code to lines.joinToString("\n")
        }
    }

    private var counter = 0

    private fun InstancePublicKey.sql() = "'\\x${toByteArray().toHexString()}'"

    private fun restore(backup: Backup) = Server(TestPostgres.copyOf(backup.database)).also { server ->
        server.keyFile.parent.createDirectories()
        for ((name, content) in backup.files) server.keyFile.resolveSibling(name).writeBytes(content)
    }

    private suspend fun TestFederation.state(): InstanceKeyState = settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings.key

    private suspend fun TestFederation.document(): InstanceDocument = checkNotNull(
        InstanceDocument.parse(settings.getInstanceDocument(GetInstanceDocumentRequest {}).document.encodeToByteArray(), domain("a.example")),
    )

    private fun Server.keys(): List<InstancePublicKey> = run {
        val document = document()
        assertEquals(key, document.currentKey)
        document.provenOlderKeys + document.currentKey
    }

    /** A rotation that waits, because a static web server has the old document. */
    private suspend fun TestFederation.startWaitingRotation(): String {
        network.documents["a.example"] = loaded(document())
        return startRotation().settings.key.nextKeyId.also { assertTrue(state().rotationWaits) }
    }

    /** The backups of one instance before, during, and after a rotation. */
    private inner class History {
        val server = Server()
        val old = server.run { state().id.also { id -> settings.confirmKeyBackup(ConfirmKeyBackupRequest { keyId = id }) } }
        val before = server.backUp()
        val new = server.run { startWaitingRotation() }
        val during = server.backUp()
        init {
            server.run { settings.finishKeyRotation(FinishKeyRotationRequest { keyId = new }) }
            network.documents.clear()
        }
        val after = server.backUp()
    }

    @Test
    fun allParts() {
        val history = History()
        restore(history.before).run {
            assertEquals(history.old to true, state().id to state().backupConfirmed)
        }
        restore(history.after).run {
            // The administrator has to confirm the backup of the new key.
            assertEquals(history.new to false, state().id to state().backupConfirmed)
        }
    }

    @Test
    fun databaseWithoutTheFile() {
        val history = History()
        for (files in listOf(emptyMap(), mapOf("instance.key" to ByteArray(10)))) {
            val server = restore(history.after.with(files))
            val message = server.failToStart()
            for (part in listOf(history.new, "Restore the file from the backup", "\"new-identity\"")) assertContains(message, part)
            assertFalse("accept-key" in message)
            assertEquals(files.keys, server.files.keys)
            assertEquals(1, server.command("accept-key", "a.example").first)
        }
    }

    /** The file is older than the database. Other instances never go back to its key. */
    @Test
    fun fileFromBeforeARotation() {
        val history = History()
        val server = restore(history.after.with(history.before.files))
        val message = server.failToStart()
        for (part in listOf(history.new, history.old, "this instance replaced", "Restore a newer file", "\"new-identity\"")) assertContains(message, part)
        val (code, output) = server.command("accept-key", "a.example", "--confirm", history.old)
        assertEquals(1, code)
        assertContains(output, "this instance replaced")
        assertContains(server.failToStart(), history.new)

        // The files from the middle of the rotation have the new key.
        assertEquals(history.new, restore(history.after.with(history.during.files)).run { state().id })
    }

    /** The database is older than the file, and nobody else has the document: this instance makes it. */
    @Test
    fun databaseFromBeforeARotation() {
        val history = History()
        val server = restore(history.before.with(history.after.files))
        val message = server.failToStart()
        for (part in listOf(history.old, history.new, "\"accept-key\"")) assertContains(message, part)
        for (wrong in listOf(emptyList(), listOf("--confirm", history.old))) {
            val (code, output) = server.command("accept-key", "a.example", *wrong.toTypedArray())
            assertEquals(2, code)
            assertContains(output, "accept-key a.example --confirm ${history.new}")
            assertContains(server.failToStart(), history.old)
        }
        assertEquals(0, server.command("accept-key", "a.example", "--confirm", history.new).first)
        // Without the proof of the old key, the document has only the new one.
        assertEquals(listOf(history.new), server.keys().map { it.id })
        assertFalse(server.run { state().backupConfirmed })
        assertContentEquals(history.after.files["instance.key"], server.keyFile.readBytes())
        assertContains(server.command("accept-key", "a.example").second, "Nothing changed")
    }

    /** A static web server has the document with all proofs. */
    @Test
    fun databaseFromBeforeARotationWithAPublishedDocument() {
        val history = History()
        val document = history.server.run { document() }
        val server = restore(history.before.with(history.after.files))
        network.documents["a.example"] = loaded(documentOf("a.example", InstanceKey.generate()))
        val (code, output) = server.command("accept-key", "a.example")
        assertEquals(2, code)
        assertContains(output, "The published document has another key")

        network.documents["a.example"] = { DocumentLoad.Loaded(document) }
        assertEquals(0, server.command("accept-key", "a.example").first)
        assertEquals(listOf(history.old, history.new), server.keys().map { it.id })
    }

    /** The old key and the next one are in the files, so the service starts with the old one and knows nothing about the other one. */
    @Test
    fun databaseFromBeforeARotationWithFilesFromTheMiddle() {
        val history = History()
        val server = restore(history.before.with(history.during.files))
        val lines = logged { assertEquals(history.old, server.run { state().id }) }
        assertTrue(lines.any { "accept-key" in it && history.new in it }, "$lines")
        assertEquals(0, server.command("accept-key", "a.example", "--confirm", history.new).first)
        assertEquals(listOf(history.new), server.keys().map { it.id })
        // The command keeps the old key too.
        assertContentEquals(history.before.files["instance.key"], server.files["instance.key.replaced-1"])
    }

    @Test
    fun backupFromTheMiddleOfARotation() {
        val history = History()
        restore(history.during).run {
            assertTrue(state().rotationWaits)
            assertEquals(history.old to history.new, state().id to state().nextKeyId)
            settings.finishKeyRotation(FinishKeyRotationRequest { keyId = history.new })
            assertEquals(listOf(history.old), document().provenOlderKeys.map { it.id })
        }
        // One of the two files is missing.
        val current = restore(history.during.with(history.during.files - "instance.key.next"))
        val message = current.failToStart()
        for (part in listOf("A rotation waits", history.new, "Restore the file from the backup", "\"cancel-rotation\"")) assertContains(message, part)
    }

    /** The database has the proof for the next key, so the instance continues without its old key. */
    @Test
    fun theCurrentKeyIsLostDuringARotation() {
        val history = History()
        val onlyNext = history.during.files - "instance.key"
        for (files in listOf(onlyNext, history.after.files)) {
            val server = restore(history.during.with(files))
            assertContains(server.failToStart(), "\"accept-key\"")
            assertEquals(0, server.command("accept-key", "a.example").first)
            assertEquals(listOf(history.old, history.new), server.keys().map { it.id })
            assertEquals(setOf("instance.key"), server.files.keys)
        }
    }

    /** A database from before the first start with a domain. */
    @Test
    fun keyFileWithAnEmptyDatabase() {
        val history = History()
        val server = Server()
        server.keyFile.parent.createDirectories()
        server.keyFile.writeBytes(history.after.files.getValue("instance.key"))
        assertContains(server.failToStart(), "\"accept-key\"")
        assertEquals(1, server.command("new-identity", "a.example").first)
        assertEquals(0, server.command("accept-key", "a.example", "--confirm", history.new).first)
        assertEquals(listOf(history.new), server.keys().map { it.id })
    }

    @Test
    fun newIdentityNeedsTwoSteps() {
        val history = History()
        for (backup in listOf(history.after, history.during, history.after.with(emptyMap()), history.after.with(history.before.files))) {
            val server = restore(backup)
            val current = if (backup === history.during) history.old else history.new
            for (wrong in listOf(emptyList(), listOf("--confirm", "x"))) {
                val (code, output) = server.command("new-identity", "a.example", *wrong.toTypedArray())
                assertEquals(2, code)
                assertContains(output, "new-identity a.example --confirm $current")
                assertEquals(backup.files.keys, server.files.keys)
            }
            assertEquals(0, server.command("new-identity", "a.example", "--confirm", current).first)
            val key = server.keys().single()
            assertTrue(key.id !in listOf(history.old, history.new))
            server.run { assertFalse(state().rotationWaits || state().backupConfirmed) }
            // No key is lost, also when the file belongs to another instance.
            for ((name, content) in backup.files) assertContentEquals(content, server.files["$name.replaced-1"])
            assertEquals(PosixFilePermissions.fromString("rw-------"), Files.getPosixFilePermissions(server.keyFile))
            // The same command from the history of the shell.
            assertEquals(2, server.command("new-identity", "a.example", "--confirm", current).first)
            assertEquals(listOf(key), server.keys())
        }
    }

    @Test
    fun commandsRefuseTheWrongInstanceAndARunningService() {
        val server = Server()
        val id = server.run {
            for (command in listOf("new-identity", "accept-key", "cancel-rotation")) {
                val (code, output) = server.command(command, "a.example", "--confirm", key.id)
                assertEquals(1, code)
                assertContains(output, "The service still runs")
            }
            key.id
        }
        for (command in listOf("new-identity", "accept-key", "cancel-rotation")) {
            val (code, output) = server.command(command, "b.example", "--confirm", id)
            assertEquals(1, code)
            assertContains(output, "The domain of this instance is a.example")
        }
        for (args in listOf(listOf("new-identity"), listOf("new-identity", "a.example", "--confirm"), listOf("new-identity", "--confirm", id), listOf("x", "a.example"), listOf("backup-keys", "a", "--confirm", "b"))) {
            assertEquals(2, server.command(*args.toTypedArray()).first)
        }
        // The configuration has the name in the command, and the database belongs to another instance.
        val other = TestPostgres.createDatabase()
        TestFederation("b.example", database = other).close()
        server.database = other
        assertContains(server.command("new-identity", "a.example", "--confirm", id).second, "The database belongs to the domain b.example")
    }

    @Test
    fun backupHasEachKeyThatTheDatabaseExpects() {
        val server = Server()
        assertEquals(1, server.command("backup-keys", directory.resolve("empty").toString()).first)
        val target = directory.resolve("backup-1")
        val old = server.run {
            // The service runs.
            assertEquals(0, server.command("backup-keys", target.toString()).first)
            key.id
        }
        assertEquals(setOf("instance.key"), target.listDirectoryEntries().map { it.name }.toSet())
        assertEquals(PosixFilePermissions.fromString("rw-------"), Files.getPosixFilePermissions(target.resolve("instance.key")))
        // It never replaces a file, because this can be the only copy of another key.
        assertContains(server.command("backup-keys", target.toString()).second, "exists already")

        server.run { startWaitingRotation() }
        val during = directory.resolve("backup-2")
        assertEquals(0, server.command("backup-keys", during.toString()).first)
        assertEquals(server.files.mapValues { it.value.toList() }, during.listDirectoryEntries().associate { it.name to it.readBytes().toList() })
        assertEquals(old, restore(Backup(server.database, during.listDirectoryEntries().associate { it.name to it.readBytes() })).run { key.id })

        Files.delete(server.keyFile.resolveSibling("instance.key.next"))
        val useless = directory.resolve("backup-3")
        assertContains(server.command("backup-keys", useless.toString()).second, "useless")
        assertFalse(useless.exists())

        // The file has a valid key, but it isn't the one of the database.
        val history = History()
        assertContains(restore(history.after.with(history.before.files)).command("backup-keys", useless.toString()).second, "useless")
        assertFalse(useless.exists())
    }

    /** The service of an older version can run, so the command doesn't change its database. */
    @Test
    fun backupNeverMigratesTheDatabase() {
        val server = Server()
        val version = { server.sql("SELECT max(version) FROM flyway_schema_history") }
        assertContains(server.command("backup-keys", directory.resolve("none").toString()).second, "nothing to save")
        assertEquals(listOf("f"), server.sql("SELECT to_regclass('flyway_schema_history') IS NOT NULL"))
        server.migrate("2")
        val key = InstanceKey.generate()
        server.write("INSERT INTO instance_key (public_key, state) VALUES (${key.publicKey.sql()}, 'CURRENT')")
        server.keyFile.parent.createDirectories()
        server.keyFile.writeBytes(key.toPkcs8())
        val target = directory.resolve("old-version")
        assertEquals(0, server.command("backup-keys", target.toString()).first)
        assertContentEquals(key.toPkcs8(), target.resolve("instance.key").readBytes())
        assertEquals(listOf("2"), version())
    }

    /** Other instances never accept a replaced key again, so no command and no message leads back to it. */
    @Test
    fun aReplacedKeyNeverComesBack() {
        val history = History()
        val afterNewIdentity = restore(history.after)
        assertEquals(0, afterNewIdentity.command("new-identity", "a.example", "--confirm", history.new).first)
        val afterAcceptKey = restore(history.before.with(history.after.files))
        assertEquals(0, afterAcceptKey.command("accept-key", "a.example", "--confirm", history.new).first)
        val afterBoth = restore(history.before.with(history.after.files))
        assertEquals(0, afterBoth.command("accept-key", "a.example", "--confirm", history.new).first)
        assertEquals(0, afterBoth.command("new-identity", "a.example", "--confirm", history.new).first)
        for ((server, files) in listOf(
            afterNewIdentity to listOf(history.before.files, history.after.files), afterAcceptKey to listOf(history.before.files),
            afterBoth to listOf(history.before.files, history.after.files),
        )) {
            val current = server.run { state().id }
            for (old in files) {
                val key = InstanceKey.load(old.getValue("instance.key"))!!.publicKey.id
                server.keyFile.writeBytes(old.getValue("instance.key"))
                val message = server.failToStart()
                assertContains(message, "the key $key, which this instance replaced")
                assertFalse("accept-key" in message, message)
                // A document of an attacker with the stolen key changes nothing.
                network.documents["a.example"] = loaded(documentOf("a.example", InstanceKey.load(old.getValue("instance.key"))!!))
                val (code, output) = server.command("accept-key", "a.example", "--confirm", key)
                network.documents.clear()
                assertEquals(1, code)
                assertContains(output, "this instance replaced")
                assertContains(server.failToStart(), current)
            }
        }
    }

    /** The database of the version before the table for the replaced keys. */
    @Test
    fun anUpdateRemembersTheReplacedKeys() {
        val server = Server()
        val (old, current) = List(2) { InstanceKey.generate() }
        server.migrate("3")
        server.write("INSERT INTO instance (domain, mode) VALUES ('a.example', 'OPEN')")
        server.write("INSERT INTO instance_key (public_key, state) VALUES (${old.publicKey.sql()}, 'OLD'), (${current.publicKey.sql()}, 'CURRENT')")
        server.keyFile.parent.createDirectories()
        server.keyFile.writeBytes(current.toPkcs8())
        assertEquals(0, server.command("new-identity", "a.example", "--confirm", current.publicKey.id).first)
        server.keyFile.writeBytes(old.toPkcs8())
        assertContains(server.command("accept-key", "a.example", "--confirm", old.publicKey.id).second, "this instance replaced")
    }

    /** Somebody with access to the web host can publish any document, and somebody with access to the database can write any row. */
    @Test
    fun aProofNeedsAChainFromTheKeyOfTheDatabase() {
        val history = History()
        val other = InstanceKey.generate()
        val old = InstanceKey.load(history.before.files.getValue("instance.key"))!!
        val new = InstanceKey.load(history.after.files.getValue("instance.key"))!!
        fun assertNoProof(server: Server, id: String, reason: String) {
            val (code, output) = server.command("accept-key", "a.example")
            assertEquals(2, code, output)
            for (part in listOf(reason, "Nothing proves", "each of them decides", "--confirm $id")) assertContains(output, part)
        }
        // The attacker has the current key of the database in no chain, or behind the own key.
        for (keys in listOf(listOf(other), listOf(InstanceKey.generate(), other), listOf(new, other))) {
            network.documents["a.example"] = loaded(documentOf("a.example", *keys.toTypedArray()))
            val server = restore(history.before.with(mapOf("instance.key" to other.toPkcs8())))
            assertNoProof(server, other.publicKey.id, "didn't sign it")
            assertContains(server.failToStart(), history.old)
        }
        // Without a key in the database, there is no key to start from.
        network.documents["a.example"] = loaded(documentOf("a.example", old, new))
        val empty = Server().also {
            it.keyFile.parent.createDirectories()
            it.keyFile.writeBytes(new.toPkcs8())
        }
        assertNoProof(empty, history.new, "didn't sign it")
        network.documents.clear()

        for (signature in listOf("NULL", "decode(repeat('00', 64), 'hex')")) {
            val server = restore(history.during.with(history.after.files))
            server.write("UPDATE instance_key SET signature = $signature WHERE state = 'NEXT'")
            assertNoProof(server, history.new, "No document is published")
            assertEquals(0, server.command("accept-key", "a.example", "--confirm", history.new).first)
            assertEquals(listOf(history.new), server.keys().map { it.id })
        }
    }

    /** The database is from before a rotation, and `instance.key.next` can have the only copy of the key that the friends know. */
    @Test
    fun aRotationKeepsAnUnknownNextKey() {
        val history = History()
        val unknown = history.during.files.getValue("instance.key.next")
        val server = restore(history.before.with(history.during.files))
        val lines = logged { server.run { startRotation() } }
        assertTrue(lines.any { history.new in it && "instance.key.next.replaced-1" in it && "docs/backup.md" in it }, "$lines")
        assertContentEquals(unknown, server.files["instance.key.next.replaced-1"])
        val wrong = server.run { state().id }
        assertTrue(wrong != history.new)

        // The repair of the guide.
        server.keyFile.writeBytes(unknown)
        val (_, question) = server.command("accept-key", "a.example")
        assertContains(question, "--confirm ${history.new}")
        assertEquals(0, server.command("accept-key", "a.example", "--confirm", history.new).first)
        assertEquals(listOf(history.new), server.keys().map { it.id })
    }

    /** The current key is there, so the instance keeps its identity. */
    @Test
    fun aLostNextKeyCancelsTheRotation() {
        val history = History()
        val server = restore(history.during.with(history.during.files - "instance.key.next"))
        assertContains(server.failToStart(), "\"cancel-rotation\"")
        // The service doesn't start in this state, so the command isn't a success.
        for (confirmed in listOf(emptyList(), listOf("--confirm", history.old), listOf("--confirm", history.new))) {
            val (code, output) = server.command("accept-key", "a.example", *confirmed.toTypedArray())
            assertEquals(1, code)
            assertContains(output, "\"cancel-rotation\"")
            assertFalse("Start the service." in output, output)
        }
        for (wrong in listOf(emptyList(), listOf("--confirm", history.old))) {
            val (code, output) = server.command("cancel-rotation", "a.example", *wrong.toTypedArray())
            assertEquals(2, code)
            for (part in listOf("static web server", "\"new-identity\"", "cancel-rotation a.example --confirm ${history.new}")) assertContains(output, part)
        }
        network.documents["a.example"] = { DocumentLoad.Loaded(history.server.run { document() }) }
        assertContains(server.command("cancel-rotation", "a.example").second, "Your published document has the next key")
        network.documents.clear()
        assertContains(server.failToStart(), history.new)

        assertEquals(0, server.command("cancel-rotation", "a.example", "--confirm", history.new).first)
        server.run {
            assertEquals(history.old to true, state().id to state().backupConfirmed)
            assertFalse(state().rotationWaits)
        }
        assertEquals(1, server.command("cancel-rotation", "a.example", "--confirm", history.new).first)
        // When the friends know the lost key and somebody finds its file, it still works.
        val found = restore(server.backUp().with(history.after.files))
        assertEquals(0, found.command("accept-key", "a.example", "--confirm", history.new).first)
        assertEquals(history.new, found.run { state().id })
    }

    @Test
    fun onlyALostNextKeyCancelsARotation() {
        val history = History()
        val complete = restore(history.during)
        assertContains(complete.command("cancel-rotation", "a.example", "--confirm", history.new).second, "isn't lost")
        assertTrue(complete.run { state().rotationWaits })
        for (files in listOf(emptyMap(), mapOf("instance.key" to InstanceKey.generate().toPkcs8()))) {
            val (code, output) = restore(history.during.with(files)).command("cancel-rotation", "a.example", "--confirm", history.new)
            assertEquals(1, code)
            assertContains(output, "doesn't have the current key")
        }
        assertContains(restore(history.after).command("cancel-rotation", "a.example", "--confirm", history.new).second, "No rotation waits")
    }

    /** After a rotation without a writable directory, only the second file has the current key. The backup has it under the normal name. */
    @Test
    fun backupHasTheNormalNames() {
        val history = History()
        val files = mapOf("instance.key" to history.before.files.getValue("instance.key"), "instance.key.next" to history.after.files.getValue("instance.key"))
        val server = restore(history.after.with(files))
        val target = directory.resolve("backup")
        assertEquals(0, server.command("backup-keys", target.toString()).first)
        assertEquals(listOf("instance.key"), target.listDirectoryEntries().map { it.name })
        assertContentEquals(history.after.files["instance.key"], target.resolve("instance.key").readBytes())
    }

    private fun logged(block: () -> Unit): List<String> {
        val logger = LoggerFactory.getLogger("ROOT") as Logger
        val appender = ListAppender<ILoggingEvent>().apply { start() }
        logger.addAppender(appender)
        try {
            block()
        } finally {
            logger.detachAppender(appender)
        }
        return appender.list.toList().map { event -> event.formattedMessage + event.throwableProxy?.let { " ${it.message}" }.orEmpty() }
    }

    /** All commands, refusals, and failures. */
    @Test
    fun noLogAndNoOutputHasAPrivateKey() {
        val outputs = mutableListOf<String>()
        val secrets = mutableSetOf<List<Byte>>()
        val lines = logged {
            val history = History()
            val servers = listOf(
                restore(history.before.with(history.after.files)), restore(history.after.with(history.before.files)), restore(history.during),
                restore(history.after), restore(history.after.with(mapOf("instance.key" to history.after.files.getValue("instance.key").copyOf(40)))),
            )
            for ((index, server) in servers.withIndex()) {
                for (command in listOf("accept-key", "cancel-rotation", "new-identity")) for (id in listOf(history.old, history.new, "x")) {
                    secrets += server.files.values.map { it.toList() }
                    outputs += server.command(command, "a.example", "--confirm", id).second
                }
                outputs += server.command("backup-keys", directory.resolve("copy-$index").toString()).second
                secrets += server.files.values.map { it.toList() }
                server.run {}
            }
        }
        assertTrue(lines.isNotEmpty() && secrets.size > 5)
        val text = (lines + outputs).joinToString("\n")
        for (content in secrets) {
            // The last 32 bytes are the key, also without the header of the file.
            for (bytes in listOf(content.toByteArray(), content.takeLast(32).toByteArray())) {
                val forms = listOf(bytes.toHexString(), Base64.getEncoder().withoutPadding().encodeToString(bytes), Base64.getUrlEncoder().withoutPadding().encodeToString(bytes), bytes.joinToString(", "))
                for (form in forms) assertFalse(form in text)
            }
        }
        assertFalse("PRIVATE KEY" in text)
    }
}
