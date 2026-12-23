package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.federation.instance.InstanceKeyException
import io.github.mr3zee.artlibrary.friends.v1.ConfirmKeyBackupRequest
import io.github.mr3zee.artlibrary.friends.v1.FederationMode
import io.github.mr3zee.artlibrary.friends.v1.FriendsService
import io.github.mr3zee.artlibrary.friends.v1.GetFriendsRequest
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentRequest
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsRequest
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettings
import io.github.mr3zee.artlibrary.friends.v1.SetFederationModeRequest
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.withService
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

/** The key file, the document, and the rotation of the own key. */
class InstanceKeyTest {
    private val database: DatabaseConfig = TestPostgres.createDatabase()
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
            repeat(2) { settings.startKeyRotation(StartKeyRotationRequest {}) }
            val waiting = settings().key
            assertTrue(waiting.rotationWaits)
            assertEquals(old.publicKey.id, waiting.id)
            assertEquals(old.publicKey, key)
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
            val document = document()
            network.documents["a.example"] = loaded(document)
            contact.checkRotation()
            assertEquals(document.currentKey, key)
            val settings = settings().key
            assertEquals(key.id, settings.id)
            // The old backup is useless.
            assertFalse(settings.rotationWaits || settings.backupConfirmed)
            assertStatus(GrpcStatusCode.ABORTED) { this.settings.confirmKeyBackup(ConfirmKeyBackupRequest { keyId = old.id }) }
            key
        }
        assertFalse(nextFile.exists())
        assertTrue(new != old)
        assertEquals(new, run { key })
    }

    /** The database already has the new current key, and the file still has the old one. */
    @Test
    fun finishesARotationAfterAStop() {
        val old = run {
            keyFile.readBytes().also {
                settings.startKeyRotation(StartKeyRotationRequest {})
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

    @Test
    fun documentHasOnlyTheNewestKeys() = run {
        repeat(22) { settings.startKeyRotation(StartKeyRotationRequest {}) }
        assertEquals(InstanceDocument.MAX_KEYS - 1, document().provenOlderKeys.size)
        assertEquals(key, document().currentKey)
    }

    @Test
    fun externalPortHasOnlyTheContractOfOtherInstances() = run {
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
