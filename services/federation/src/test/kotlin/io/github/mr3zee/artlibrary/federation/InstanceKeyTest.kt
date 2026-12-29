package io.github.mr3zee.artlibrary.federation

import com.google.protobuf.kotlin.toInstant
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.federation.instance.InstanceKeyException
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.github.mr3zee.artlibrary.friends.v1.ConfirmKeyBackupRequest
import io.github.mr3zee.artlibrary.friends.v1.FederationMode
import io.github.mr3zee.artlibrary.friends.v1.FinishKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.FriendsService
import io.github.mr3zee.artlibrary.friends.v1.GetFriendsRequest
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentRequest
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsRequest
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettings
import io.github.mr3zee.artlibrary.friends.v1.SetFederationModeRequest
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.attribute.PosixFilePermissions
import kotlin.io.path.createTempDirectory
import kotlin.io.path.exists
import kotlin.io.path.moveTo
import kotlin.io.path.readBytes
import kotlin.io.path.writeBytes
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.withService

/** The key file, the document, and the rotation of the own key. */
class InstanceKeyTest {
    private val database: DatabaseConfig = TestPostgres.createDatabase("federation")
    private val keyFile: Path = createTempDirectory("federation-test").resolve("data").resolve("instance.key")
    private val nextFile: Path = keyFile.resolveSibling("instance.key.next")
    private val network = TestNetwork()

    private fun start() = TestFederation("a.example", database = database, keyFile = keyFile, network = network)

    private fun <T> run(test: suspend TestFederation.() -> T): T = start().use { runBlocking { it.test() } }

    private suspend fun TestFederation.settings(): InstanceSettings = settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings

    private suspend fun TestFederation.document(): InstanceDocument =
        parse(settings.getInstanceDocument(GetInstanceDocumentRequest {}).document)

    private fun parse(text: String) = checkNotNull(InstanceDocument.parse(text.encodeToByteArray(), domain("a.example")))

    private fun failToStart(): String = assertFailsWith<InstanceKeyException> { start().close() }.message.orEmpty()

    @Test
    fun createsTheKeyOneTime() {
        val first = run {
            assertEquals(listOf(key), document().let { it.provenOlderKeys + it.currentKey })
            assertEquals("a.example" to 443, document().endpoints.single().let { it.host.toString() to it.port })
            val key = settings().key
            assertFalse(key.backupConfirmed || key.rotationWaits)
            assertEquals(this.key.id, key.id)
            assertEquals(key.id, person("ann").createInvite().ticket.keyId)
            key.id
        }
        assertEquals(PosixFilePermissions.fromString("rw-------"), Files.getPosixFilePermissions(keyFile))
        assertFalse(nextFile.exists())
        assertEquals(first, run { key.id })
    }

    @Test
    fun databaseHasNoPrivateKey() {
        val rows = run { select("SELECT encode(public_key, 'hex'), signature IS NULL FROM instance_key") { it.getString(1) to it.getBoolean(2) } }
        val secret = keyFile.readBytes().takeLast(32).toByteArray().toHexString()
        assertTrue(rows.single().second && rows.single().first != secret)
    }

    @Test
    fun doesNotStartWithoutTheKey() {
        val id = run { key.id }
        val content = keyFile.readBytes()
        Files.delete(keyFile)
        assertTrue(id in failToStart())
        // It never makes a new identity.
        assertFalse(keyFile.exists() || nextFile.exists())

        for (other in listOf(InstanceKey.generate().toPkcs8(), content.copyOf(10), ByteArray(0))) {
            keyFile.writeBytes(other)
            assertTrue(id in failToStart())
            assertContentEquals(other, keyFile.readBytes())
        }
        keyFile.writeBytes(content)
        assertEquals(id, run { key.id })
    }

    @Test
    fun neverReplacesAKeyThatTheDatabaseDoesNotKnow() {
        Files.createDirectories(keyFile.parent)
        val content = InstanceKey.generate().toPkcs8()
        keyFile.writeBytes(content)
        failToStart()
        assertContentEquals(content, keyFile.readBytes())
    }

    /** The database has the public key, and the service stopped before it renamed the file. */
    @Test
    fun findsTheKeyAfterAStop() {
        val id = run { key.id }
        keyFile.moveTo(nextFile)
        assertEquals(id, run { key.id })
        assertTrue(keyFile.exists() && !nextFile.exists())
    }

    @Test
    fun hasNoDocumentInTheModeOff() = run {
        settings.setFederationMode(SetFederationModeRequest { mode = FederationMode.OFF })
        assertStatus(GrpcStatusCode.NOT_FOUND) { settings.getInstanceDocument(GetInstanceDocumentRequest {}) }
        // The administrator sees it, for a static web server.
        assertEquals(key, parse(settings().key.document).currentKey)
    }

    @Test
    fun rotatesAfterThePublication() {
        val old = run {
            val old = contact.keys.current
            settings.confirmKeyBackup(ConfirmKeyBackupRequest { keyId = old.publicKey.id })
            assertTrue(settings().key.backupConfirmed)
            // A static web server has the old document.
            network.documents["a.example"] = loaded(documentOf("a.example", old))
            val before = settings().key
            repeat(2) { startRotation() }
            val waiting = settings().key
            assertTrue(waiting.rotationWaits)
            assertEquals(before.currentSince, waiting.currentSince)
            assertEquals(old.publicKey.id, waiting.id)
            assertEquals(old.publicKey, key)
            // The other instances don't see the new key before the service signs with it.
            assertEquals(old.publicKey, document().currentKey)
            assertEquals(parse(waiting.document).currentKey.id, waiting.nextKeyId)
            // The second call made no other key.
            assertEquals(listOf(old.publicKey), parse(waiting.document).provenOlderKeys)
            old.publicKey
        }
        // The next key survives a restart, and nobody can start the service without it.
        val next = nextFile.readBytes()
        Files.delete(nextFile)
        assertTrue("next key" in failToStart())
        nextFile.writeBytes(next)

        val new = run {
            contact.checkRotation()
            assertEquals(old, key)
            val waitingSince = settings().key.currentSince.toInstant()
            val document = parse(settings().key.document)
            network.documents["a.example"] = loaded(document)
            contact.checkRotation()
            assertEquals(document.currentKey, key)
            val settings = settings().key
            assertEquals(key.id, settings.id)
            // The letter about the missing backup is new.
            assertTrue(settings.currentSince.toInstant() > waitingSince)
            // The old backup is useless.
            assertFalse(settings.rotationWaits || settings.backupConfirmed || settings.presence.hasNextKeyId)
            assertEquals(key, document().currentKey)
            assertRefused(GrpcStatusCode.ABORTED, RefusalReason.KEY_CHANGED) { this.settings.confirmKeyBackup(ConfirmKeyBackupRequest { keyId = old.id }) }
            key
        }
        assertFalse(nextFile.exists())
        assertTrue(new != old)
        assertEquals(new, run { key })
    }

    /** A second click, or a second administrator. */
    @Test
    fun startsARotationOnlyFromTheCurrentKey() = run {
        val old = key.id
        suspend fun start(id: String) = settings.startKeyRotation(StartKeyRotationRequest { keyId = id })
        for (id in listOf("", "x")) assertRefused(GrpcStatusCode.ABORTED, RefusalReason.KEY_CHANGED) { start(id) }
        val results = coroutineScope { List(2) { async { runCatching { start(old) } } }.awaitAll() }
        // The second call comes after the rotation and fails, or it comes during the rotation and joins it. Together they make one new key.
        for (failure in results.mapNotNull { it.exceptionOrNull() }) assertRefused(GrpcStatusCode.ABORTED, RefusalReason.KEY_CHANGED) { throw failure }
        assertEquals(setOf(key.id), results.mapNotNull { it.getOrNull()?.settings?.key?.id }.toSet())
        assertEquals(listOf(old), document().provenOlderKeys.map { it.id })
        assertRefused(GrpcStatusCode.ABORTED, RefusalReason.KEY_CHANGED) { start(old) }
        assertEquals(1, document().provenOlderKeys.size)
    }

    /** A call can load the document before another rotation ends, and compare it with the current key after that. */
    @Test
    fun callsAtTheSameTimeMakeOneKeyInEachRound() = run {
        repeat(40) { round ->
            val old = key.id
            val results = coroutineScope {
                List(4) { async(Dispatchers.Default) { runCatching { settings.startKeyRotation(StartKeyRotationRequest { keyId = old }) } } }.awaitAll()
            }
            assertTrue(results.any { it.isSuccess }, "Round $round: no call started a rotation")
            for (failure in results.mapNotNull { it.exceptionOrNull() }) assertRefused(GrpcStatusCode.ABORTED, RefusalReason.KEY_CHANGED) { throw failure }
            assertEquals(setOf(key.id), results.mapNotNull { it.getOrNull()?.settings?.key?.id }.toSet(), "Round $round")
            assertEquals(old, document().provenOlderKeys.last().id, "Round $round: more than one new key")
        }
    }

    /** Nothing can replace the key file. The only copy of the current key is in the other file, and no call deletes it. */
    @Test
    fun keepsTheCurrentKeyWhenTheFileCantChange() {
        fun setWritable(isWritable: Boolean) {
            Files.setPosixFilePermissions(keyFile.parent, PosixFilePermissions.fromString(if (isWritable) "rwx------" else "r-x------"))
        }
        run {
            network.documents["a.example"] = loaded(documentOf("a.example", contact.keys.current))
            val next = startRotation().settings.key.nextKeyId
            setWritable(false)
            try {
                val finished = settings.finishKeyRotation(FinishKeyRotationRequest { keyId = next }).settings.key
                assertEquals(next to next, finished.id to key.id)
                network.documents["a.example"] = loaded(documentOf("a.example", contact.keys.current))
                assertRefused(GrpcStatusCode.FAILED_PRECONDITION, RefusalReason.KEY_FILE_WRONG) { startRotation() }
                // The administrator would save the old key.
                assertRefused(GrpcStatusCode.FAILED_PRECONDITION, RefusalReason.KEY_FILE_WRONG) { settings.confirmKeyBackup(ConfirmKeyBackupRequest { keyId = next }) }
            } finally {
                setWritable(true)
            }
        }
        setWritable(false)
        val current = try {
            run { contact.keys.current }
        } finally {
            setWritable(true)
        }
        assertContentEquals(current.toPkcs8(), nextFile.readBytes())
        run {
            network.documents["a.example"] = loaded(documentOf("a.example", current))
            assertTrue(startRotation().settings.key.rotationWaits)
            assertContentEquals(current.toPkcs8(), keyFile.readBytes())
        }
        assertEquals(current.publicKey, run { key })
    }

    /** An older version could finish a rotation two times. Then the instance had no current key and didn't start. */
    @Test
    fun startsWithoutACurrentKeyInTheDatabase() {
        val id = run {
            startRotation()
            execute("UPDATE instance_key SET state = 'OLD'")
            key.id
        }
        repeat(2) { assertEquals(id, run { settings().key.id }) }
    }

    /** Otherwise the friends trust the new key, and the service signs with the old one. */
    @Test
    fun refusesARotationThatNoFriendCanCheck() = run {
        val old = key
        suspend fun refused(text: String, reason: RefusalReason) {
            val message = assertRefused(GrpcStatusCode.FAILED_PRECONDITION, reason) { startRotation() }
            assertTrue(text in message.orEmpty(), message)
            assertEquals(old to old, key to parse(settings().key.document).currentKey)
            assertFalse(settings().key.rotationWaits || nextFile.exists())
        }
        network.withoutWayToItself += "a.example"
        refused("can't load its own document from https://a.example/.well-known/art-library (CONNECTION)", RefusalReason.DOCUMENT_NOT_LOADED)
        network.withoutWayToItself.clear()
        network.documents["a.example"] = loaded(documentOf("a.example", InstanceKey.generate()))
        refused("has another key", RefusalReason.DOCUMENT_HAS_OTHER_KEY)
        network.documents.clear()
        settings.setFederationMode(SetFederationModeRequest { mode = FederationMode.OFF })
        refused("In the mode \"off\"", RefusalReason.MODE_OFF)
        settings.setFederationMode(SetFederationModeRequest { mode = FederationMode.OPEN })
        startRotation()
        assertTrue(key != old && key == document().currentKey)
    }

    /** The network changed during the rotation, so the service can't see the published document any more. */
    @Test
    fun theAdministratorFinishesARotation() = run {
        val old = contact.keys.current
        suspend fun finish(id: String) = settings.finishKeyRotation(FinishKeyRotationRequest { keyId = id }).settings.key
        assertRefused(GrpcStatusCode.FAILED_PRECONDITION, RefusalReason.NO_ROTATION) { finish("x") }
        network.documents["a.example"] = loaded(documentOf("a.example", old))
        val next = startRotation().settings.key.nextKeyId
        network.withoutWayToItself += "a.example"
        contact.checkRotation()
        assertEquals(old.publicKey, key)

        assertRefused(GrpcStatusCode.ABORTED, RefusalReason.KEY_CHANGED) { finish(old.publicKey.id) }
        val finished = finish(next)
        assertEquals(next to false, finished.id to finished.rotationWaits)
        assertEquals(next to next, key.id to document().currentKey.id)
        // The answer of the first call can get lost.
        assertEquals(next, finish(next).id)
    }

    /** The database already has the new current key, and the file still has the old one. */
    @Test
    fun finishesARotationAfterAStop() {
        val old = run {
            keyFile.readBytes().also {
                startRotation()
                assertEquals(1, document().provenOlderKeys.size)
            }
        }
        val new = keyFile.readBytes()
        assertFalse(old.contentEquals(new))
        nextFile.writeBytes(new)
        keyFile.writeBytes(old)
        run { assertContentEquals(new, contact.keys.current.toPkcs8()) }
        assertContentEquals(new, keyFile.readBytes())
    }

    /** Another instance follows a changed endpoint only with a higher number. */
    @Test
    fun eachStartGetsTheNumberOfItsTime() {
        fun version(host: String, clock: TestClock): Long = TestFederation(
            "a.example", database = database, keyFile = keyFile, network = network, clock = clock,
            configure = { it.copy(publicEndpoint = PublicEndpoint(domain(host), 443)) },
        ).use { runBlocking { checkNotNull(it.document().endpointsVersion) } }

        val clock = TestClock()
        val first = version("old.a.example", clock)
        assertEquals(clock.now().epochSeconds, first)
        assertEquals(first, version("old.a.example", clock))
        // After the restore of a backup, the other instances can know a number between the two starts.
        clock.advance(1.days)
        assertEquals(clock.now().epochSeconds, version("old.a.example", clock))
        clock.advance(1.days)
        val second = version("new.a.example", clock)
        assertEquals(clock.now().epochSeconds, second)
        // Also when the clock goes back.
        assertEquals(second, version("new.a.example", TestClock()))
        assertEquals(second + 1, version("old.a.example", TestClock()))
    }

    @Test
    fun documentHasOnlyTheNewestKeys() = run {
        repeat(22) { startRotation() }
        assertEquals(InstanceDocument.MAX_KEYS - 1, document().provenOlderKeys.size)
        assertEquals(key, document().currentKey)
    }

    @Test
    fun externalPortHasOnlyTheContractOfOtherInstances(): Unit = run {
        val client = grpcClient("$LOOPBACK:${server.externalPort}", OpenTelemetry.noop())
        try {
            assertStatus(GrpcStatusCode.UNIMPLEMENTED) { client.withService<Health>().check(HealthCheckRequest {}) }
            assertStatus(GrpcStatusCode.UNIMPLEMENTED) {
                client.withService<FriendsService>().getFriends(GetFriendsRequest { accountId = "x" })
            }
        } finally {
            client.shutdownNow()
        }
    }

    @Test
    fun instanceWithoutDomainHasNoKeyAndNoPort() = federationTest {
        assertEquals(null, server.externalPort)
        assertFalse(keyFile.exists())
    }
}
