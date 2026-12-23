package io.github.mr3zee.artlibrary.federation.instance

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.common.federation.KeyRotation
import io.github.mr3zee.artlibrary.federation.ErrorKind
import io.github.mr3zee.artlibrary.federation.InstanceKeyTable
import io.github.mr3zee.artlibrary.federation.fail
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.io.bytestring.ByteString
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import org.slf4j.LoggerFactory

/** `host:port` of the interface for other instances, as they reach it. */
data class PublicEndpoint(val host: FederationDomain, val port: Int)

internal enum class OwnKeyState { OLD, CURRENT, NEXT }

/** @property isRotationWaiting the published document doesn't have the next key yet */
internal class OwnKeyView(val id: String, val isSaved: Boolean, val isRotationWaiting: Boolean, val document: String)

/** The keys of this instance. The database has the public keys, and [KeyFile] has the private ones. */
internal class OwnKeys private constructor(
    private val database: ServiceDatabase,
    private val domain: FederationDomain,
    private val endpoint: PublicEndpoint,
    private val file: KeyFile,
    current: InstanceKey,
    next: InstanceKey?,
) {
    /** The key for all signatures. */
    @Volatile
    var current: InstanceKey = current
        private set

    @Volatile
    private var next: InstanceKey? = next

    /** One change at a time. */
    private val changes = Mutex()

    val isRotationWaiting: Boolean get() = next != null

    suspend fun view(): OwnKeyView = database.query {
        val rows = InstanceKeyTable.selectAll().orderBy(InstanceKeyTable.position, SortOrder.DESC)
            .limit(InstanceDocument.MAX_KEYS).toList().asReversed()
        val current = rows.single { it[InstanceKeyTable.state] == OwnKeyState.CURRENT }
        val list = rows.map { InstanceDocument.SignedKey(it[InstanceKeyTable.publicKey].toKey(), it[InstanceKeyTable.signature]) }
        OwnKeyView(
            id = current[InstanceKeyTable.publicKey].toKey().id,
            isSaved = current[InstanceKeyTable.isSaved],
            isRotationWaiting = rows.any { it[InstanceKeyTable.state] == OwnKeyState.NEXT },
            document = InstanceDocument.write(domain, list, endpoint.host, endpoint.port),
        )
    }

    /** Makes the next key. Does nothing when there is one already. */
    suspend fun startRotation() = changes.withLock {
        if (next != null) return@withLock
        val key = InstanceKey.generate()
        val signature = KeyRotation.sign(domain, current, key.publicKey)
        file.writeNext(key)
        database.write { insert(key.publicKey, signature, OwnKeyState.NEXT) }
        next = key
    }

    /** Signs with the next key from now on, when the [published] document has it. Returns false without a change. */
    suspend fun finishRotation(published: InstanceDocument): Boolean = changes.withLock {
        val key = next ?: return false
        if (published.currentKey != key.publicKey) return false
        database.write {
            InstanceKeyTable.update({ InstanceKeyTable.state eq OwnKeyState.CURRENT }) { it[state] = OwnKeyState.OLD }
            InstanceKeyTable.update({ InstanceKeyTable.state eq OwnKeyState.NEXT }) { it[state] = OwnKeyState.CURRENT }
        }
        current = key
        next = null
        // It deletes the old key. After a failure here, the next start does it.
        file.promoteNext()
        log.info("The instance has the new key {}. Save the key file again.", key.publicKey.id)
        true
    }

    /** The administrator saved the file of the key [keyId]. */
    suspend fun confirmBackup(keyId: String) = changes.withLock {
        val key = current.publicKey
        if (keyId != key.id) fail(ErrorKind.LOCK_CHANGED, "This isn't the current key. Save the key file again.")
        database.write {
            InstanceKeyTable.update({ InstanceKeyTable.publicKey eq key.toByteArray() }) { it[isSaved] = true }
        }
        Unit
    }

    companion object {
        private val log = LoggerFactory.getLogger(OwnKeys::class.java)

        /**
         * Creates the key only when the database has no public key.
         *
         * @throws InstanceKeyException when the file is missing or has another key. A new key would pause each friendship.
         */
        suspend fun open(database: ServiceDatabase, domain: FederationDomain, endpoint: PublicEndpoint, file: KeyFile): OwnKeys {
            val stored = database.query {
                InstanceKeyTable.selectAll().associate { it[InstanceKeyTable.state] to it[InstanceKeyTable.publicKey].toKey() }
            }
            val publicKey = stored[OwnKeyState.CURRENT] ?: return create(database, domain, endpoint, file)
            // The service stopped after the change in the database and before the change of the file.
            val current = file.read(publicKey) ?: file.readNext(publicKey)?.also { file.promoteNext() }
                ?: throw InstanceKeyException(
                    "The file ${file.path} doesn't have the instance key ${publicKey.id}. The friends on other instances know this " +
                        "key. Restore the file from the backup, or check FEDERATION_KEY_FILE.",
                )
            val next = stored[OwnKeyState.NEXT]?.let { nextKey ->
                file.readNext(nextKey) ?: throw InstanceKeyException(
                    "A rotation waits, and the file ${file.path}.next doesn't have the next key ${nextKey.id}. Other instances can " +
                        "know this key already. Restore the file from the backup.",
                )
            }
            return OwnKeys(database, domain, endpoint, file, current, next)
        }

        private suspend fun create(
            database: ServiceDatabase,
            domain: FederationDomain,
            endpoint: PublicEndpoint,
            file: KeyFile,
        ): OwnKeys {
            if (file.exists()) {
                throw InstanceKeyException(
                    "The file ${file.path} has a key, and the database has none. Restore the database that belongs to the key. For a " +
                        "new identity, move the file to another place.",
                )
            }
            val key = InstanceKey.generate()
            file.writeNext(key)
            database.write { insert(key.publicKey, signature = null, OwnKeyState.CURRENT) }
            file.promoteNext()
            log.info("The instance {} has the new key {} in {}. Save this file.", domain, key.publicKey.id, file.path)
            return OwnKeys(database, domain, endpoint, file, key, next = null)
        }

        private fun insert(key: InstancePublicKey, signature: ByteArray?, state: OwnKeyState) {
            InstanceKeyTable.insert {
                it[publicKey] = key.toByteArray()
                it[InstanceKeyTable.signature] = signature
                it[InstanceKeyTable.state] = state
            }
        }
    }
}

/**
 * The keys that the database had. The check of a key takes about 1 ms. Without this cache, a record with a key makes an answer slower than
 * no record, and the time tells that a user exists (P-046). A message has the key of its signature here before the service reads a record.
 */
private val checkedKeys = ConcurrentHashMap<ByteString, InstancePublicKey>()
private const val MAX_CHECKED_KEYS = 20_000

internal fun ByteArray.toKey(): InstancePublicKey {
    if (checkedKeys.size >= MAX_CHECKED_KEYS) checkedKeys.clear()
    return checkedKeys.computeIfAbsent(ByteString(this)) {
        checkNotNull(InstancePublicKey.parse(this)) { "The database has a key that isn't valid" }
    }
}
