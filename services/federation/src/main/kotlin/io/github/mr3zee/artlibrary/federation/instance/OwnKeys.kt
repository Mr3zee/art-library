package io.github.mr3zee.artlibrary.federation.instance

import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.common.federation.KeyRotation
import io.github.mr3zee.artlibrary.federation.ChangeLock
import io.github.mr3zee.artlibrary.federation.ErrorKind
import io.github.mr3zee.artlibrary.federation.InstanceKeyTable
import io.github.mr3zee.artlibrary.federation.InstanceTable
import io.github.mr3zee.artlibrary.federation.fail
import io.github.mr3zee.artlibrary.federation.toKotlin
import java.util.concurrent.ConcurrentHashMap
import kotlin.time.Instant
import kotlin.uuid.Uuid
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.io.bytestring.ByteString
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.javatime.CurrentTimestampWithTimeZone
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import org.slf4j.LoggerFactory

/** `host:port` of the interface for other instances, as they reach it. */
data class PublicEndpoint(val host: FederationDomain, val port: Int)

internal enum class OwnKeyState { OLD, CURRENT, NEXT }

/**
 * @property currentSince the time when the key became the current one
 * @property nextId the next key, when a rotation waits
 * @property document has the next key too, so that the administrator can upload it
 */
internal class OwnKeyView(val id: String, val isSaved: Boolean, val currentSince: Instant, val nextId: String?, val document: String)

/** @property isFromHere this service made the document for this load. So a change of the keys changes the published document at once. */
internal class PublishedDocument(val load: DocumentLoad, val isFromHere: Boolean)

/** The keys of this instance. The database has the public keys, and [KeyFile] has the private ones. */
internal class OwnKeys private constructor(
    private val database: ServiceDatabase,
    private val domain: FederationDomain,
    private val endpoint: PublicEndpoint,
    private val endpointsVersion: Long,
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

    private val changes = ChangeLock()

    /**
     * A change failed. The database can have it, for example when the connection broke during the commit. The next use of [locked] loads the
     * keys again.
     */
    private var isUnclear = false

    /** One load of the own document at a time, because each one has its own [marker]. */
    private val loads = Mutex()

    /** Only the public document has it, and only during a load of [loadPublished]. */
    @Volatile
    private var marker: String? = null

    val endpointText: String get() = "${endpoint.host}:${endpoint.port}"
    val numberOfEndpoints: Long get() = endpointsVersion

    /** Compares the published [document] with the own state, for the self-test. The next key is fine while a rotation waits. */
    fun problemOf(document: InstanceDocument): Reason? = when {
        document.currentKey != current.publicKey && document.currentKey != next?.publicKey -> Reason.OTHER_KEY
        document.endpoints.none { it.host == endpoint.host && it.port == endpoint.port } -> Reason.OTHER_ENDPOINT
        document.endpointsVersion == null -> Reason.ENDPOINT_NOT_SIGNED
        else -> null
    }

    private suspend fun <T> locked(action: suspend () -> T): T = changes.withLock {
        if (isUnclear) load()
        action()
    }

    private suspend fun load() {
        val (current, next) = checkNotNull(read(database, file)) { "The database has no instance key." }
        this.current = current
        this.next = next
        isUnclear = false
    }

    suspend fun isRotationWaiting(): Boolean = locked { next != null }

    /** The lock keeps the document and the key for the signatures together. */
    suspend fun view(): OwnKeyView = locked {
        val rows = database.query { rows() }
        val current = rows.single { it[InstanceKeyTable.state] == OwnKeyState.CURRENT }
        OwnKeyView(
            id = current[InstanceKeyTable.publicKey].toKey().id,
            isSaved = current[InstanceKeyTable.isSaved],
            currentSince = current[InstanceKeyTable.currentAt].toKotlin(),
            nextId = next?.publicKey?.id,
            document = write(rows, next ?: this.current, marker = null),
        )
    }

    /**
     * The document for the other instances. It has the next key only when this service signs with it. Otherwise an instance that loads the
     * document trusts the next key and rejects each signature of the current one.
     */
    suspend fun publicDocument(): String = locked {
        write(database.query { rows() }.filter { it[InstanceKeyTable.state] != OwnKeyState.NEXT }, current, marker)
    }

    private fun rows() = InstanceKeyTable.selectAll().orderBy(InstanceKeyTable.position, SortOrder.DESC)
        .limit(InstanceDocument.MAX_KEYS).toList().asReversed()

    private fun write(rows: List<ResultRow>, signer: InstanceKey, marker: String?): String {
        val list = rows.map { InstanceDocument.SignedKey(it[InstanceKeyTable.publicKey].toKey(), it[InstanceKeyTable.signature]) }
        return InstanceDocument.write(domain, list, endpoint.host, endpoint.port, endpointsVersion, signer, marker)
    }

    /** Loads the document that the other instances get, and finds out if it comes from this service or from a static web server. */
    suspend fun loadPublished(load: suspend (FederationDomain) -> DocumentLoad): PublishedDocument = loads.withLock {
        val value = "marker.${Uuid.random().toHexString()}"
        marker = value
        try {
            val result = load(domain)
            PublishedDocument(result, isFromHere = result is DocumentLoad.Loaded && value in result.document.protocols)
        } finally {
            marker = null
        }
    }

    /** Returns the current key. Fails when it isn't [keyId], for example because another rotation ended. */
    suspend fun requireCurrent(keyId: String): InstancePublicKey = locked {
        checkCurrent(keyId)
        current.publicKey
    }

    private fun checkCurrent(keyId: String) {
        if (keyId != current.publicKey.id) fail(ErrorKind.LOCK_CHANGED, "This isn't the current key. Load the settings again.", RefusalReason.KEY_CHANGED)
    }

    /**
     * Makes the next key. Does nothing when there is one already.
     *
     * @param keyId the current key. So two calls at the same time make one new key.
     */
    suspend fun startRotation(keyId: String) = locked {
        checkCurrent(keyId)
        if (next != null) return@locked
        // Until the move of the last rotation, the only copy of the current key is in the file for the next one.
        requireFile()
        val key = InstanceKey.generate()
        val signature = KeyRotation.sign(domain, current, key.publicKey)
        val unknownId = file.readAnyNext()?.publicKey?.id ?: "that isn't valid"
        file.writeNext(key)?.let { copy ->
            log.warn(
                "The file {}.next had the key {}, and the database doesn't have it. The file is now {}. When the database is from an old backup, " +
                    "the friends can know this key, and they reject the new one. Then read \"The second file has an unknown key\" in docs/backup.md. " +
                    "Otherwise delete the file.",
                file.path, unknownId, copy,
            )
        }
        isUnclear = true
        database.write { StoredKeys.insert(key.publicKey, signature, OwnKeyState.NEXT) }
        next = key
        isUnclear = false
        log.info("The administrator started a rotation of the instance key. The new key is {}.", key.publicKey.id)
    }

    /**
     * Signs with the next key from now on, when the other instances can see this key: the [published] document has it, or this service makes
     * the document. Returns false without a change.
     */
    suspend fun finishRotation(published: PublishedDocument): Boolean = locked {
        val key = next ?: return@locked false
        val document = (published.load as? DocumentLoad.Loaded)?.document ?: return@locked false
        val isVisible = document.currentKey == key.publicKey || published.isFromHere && document.currentKey == current.publicKey
        if (isVisible) useNext(key)
        isVisible
    }

    /**
     * The administrator confirms that the other instances can load the document with the key [keyId]. Returns false when the service signs with
     * this key already.
     */
    suspend fun confirmRotation(keyId: String): Boolean = locked {
        val key = next
        if (key == null) {
            if (keyId == current.publicKey.id) return@locked false
            fail(ErrorKind.WRONG_STATE, "No new key waits.", RefusalReason.NO_ROTATION)
        }
        if (keyId != key.publicKey.id) fail(ErrorKind.LOCK_CHANGED, "This isn't the new key. Load the settings again.", RefusalReason.KEY_CHANGED)
        useNext(key)
        log.info("The administrator finished the rotation to the key {} without a check of the published document.", key.publicKey.id)
        true
    }

    private suspend fun useNext(key: InstanceKey) {
        isUnclear = true
        database.write {
            StoredKeys.endForGood(listOf(current.publicKey))
            InstanceKeyTable.update({ InstanceKeyTable.state eq OwnKeyState.CURRENT }) { it[state] = OwnKeyState.OLD }
            val changed = InstanceKeyTable.update({
                (InstanceKeyTable.state eq OwnKeyState.NEXT) and (InstanceKeyTable.publicKey eq key.publicKey.toByteArray())
            }) {
                it[state] = OwnKeyState.CURRENT
                it[currentAt] = CurrentTimestampWithTimeZone
            }
            // Without this check, the instance has no current key, and it doesn't start again.
            check(changed == 1) { "The database doesn't have the next key." }
        }
        current = key
        next = null
        isUnclear = false
        // It deletes the old key.
        file.promoteOrLog()
        log.info("The instance has the new key {}. Save the key file again.", key.publicKey.id)
    }

    /** Fails when the key file doesn't have the current key. First, it repeats the move of the last rotation when that one failed. */
    private fun requireFile() {
        val key = current.publicKey
        val isReady = file.read(key) != null || file.readNext(key) != null && file.promoteOrLog()
        if (!isReady) {
            fail(
                ErrorKind.WRONG_STATE,
                "The key file doesn't have the current key. Check the file, its directory, and the log of the service.",
                RefusalReason.KEY_FILE_WRONG,
            )
        }
    }

    /** The administrator saved the file of the key [keyId]. */
    suspend fun confirmBackup(keyId: String) = locked {
        val key = current.publicKey
        if (keyId != key.id) fail(ErrorKind.LOCK_CHANGED, "This isn't the current key. Save the key file again.", RefusalReason.KEY_CHANGED)
        // Otherwise the administrator saved the old key.
        requireFile()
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
        suspend fun open(
            database: ServiceDatabase,
            domain: FederationDomain,
            endpoint: PublicEndpoint,
            file: KeyFile,
            now: Instant,
        ): OwnKeys {
            val version = database.write { saveEndpoint(endpoint, now) }
            val (current, next) = read(database, file) ?: return create(database, domain, endpoint, version, file)
            return OwnKeys(database, domain, endpoint, version, file, current, next)
        }

        /** Returns the current key and the next one, or `null` when the database has no key. */
        private suspend fun read(database: ServiceDatabase, file: KeyFile): Pair<InstanceKey, InstanceKey?>? {
            val (stored, replaced) = database.query { StoredKeys.read() to StoredKeys.readReplaced() }
            val publicKey = stored.current ?: return null
            // The second file has the current key when the service stopped after the change in the database and before the change of the file.
            val current = file.read(publicKey) ?: file.readNext(publicKey)?.also { file.promoteOrLog() }
                ?: throw InstanceKeyException(problemOf(stored, replaced, publicKey, file))
            if (!stored.hasMark) {
                database.write {
                    InstanceKeyTable.update({ InstanceKeyTable.publicKey eq publicKey.toByteArray() }) { it[state] = OwnKeyState.CURRENT }
                }
                log.warn("The database had no current key. The service uses the newest key that signed.")
            }
            val next = stored.next?.let { nextKey ->
                file.readNext(nextKey) ?: throw InstanceKeyException(lostNext(nextKey, file))
            }
            val unknown = if (next == null) file.readAnyNext()?.publicKey?.takeIf { it != publicKey } else null
            if (unknown != null && unknown in replaced) {
                log.warn("The file {}.next has the key {}, which this instance replaced. Delete the file.", file.path, unknown.id)
            } else if (unknown != null) {
                log.warn(
                    "The file {}.next has the key {}, and the database doesn't know it. After the restore of an older database, use the command " +
                        "\"accept-key\" before you start a rotation. Otherwise you can delete the file.",
                    file.path, unknown.id,
                )
            }
            return current to next
        }

        /** The service doesn't start without the next key, because other instances can know it already. */
        internal fun lostNext(next: InstancePublicKey, file: KeyFile): String =
            "A rotation waits, and the file ${file.path}.next doesn't have the next key ${next.id}. " +
                (file.findCopy(next)?.let { "The file $it has this key. Copy it to ${file.path}.next. " } ?: "Restore the file from the backup. ") +
                "When the key is lost, use the command \"cancel-rotation\" to keep the current key."

        /** Why the key [expected] isn't in the files, and the repair. "Restore" in `docs/backup.md` has the same cases. */
        private fun problemOf(stored: StoredKeys, replaced: Set<InstancePublicKey>, expected: InstancePublicKey, file: KeyFile): String {
            val expectation = "the database expects the instance key ${expected.id}, which the friends on other instances know"
            val found = file.readAny()?.publicKey
            val next = stored.next
            val problem = when {
                // The database has the proof for the next key.
                next != null && (next == found || file.readNext(next) != null) ->
                    "The current key is lost, and $expectation. The key ${next.id} of the waiting rotation is there. Restore the file " +
                        "${file.path} from the backup, or use the command \"accept-key\" to continue with the next key."
                found == null ->
                    "The file ${file.path} is missing or has no valid key, and $expectation. Restore the file from the backup, or check " +
                        "FEDERATION_KEY_FILE. $LAST_WAY"
                found in replaced ->
                    "The file ${file.path} has the key ${found.id}, which this instance replaced, and $expectation. Other instances never " +
                        "accept a replaced key again. Restore a newer file. $LAST_WAY"
                else ->
                    "The file ${file.path} has the key ${found.id}, and $expectation. When the database is older than the file, use the " +
                        "command \"accept-key\". Otherwise restore the file that belongs to the database. $LAST_WAY"
            }
            return problem + file.findCopy(expected)?.let { " The file $it has the key ${expected.id}." }.orEmpty()
        }

        private const val LAST_WAY =
            "When no backup has the key, use the command \"new-identity\". Then each friend must confirm the new key."

        /** The file for the next key keeps the current key until the move works, so a failure stops nothing. */
        internal fun KeyFile.promoteOrLog(): Boolean = try {
            promoteNext()
            true
        } catch (e: InstanceKeyException) {
            log.error("The key file has an old key. The current key is only in the file with the end \".next\". Don't delete this file.", e)
            false
        }

        private suspend fun create(
            database: ServiceDatabase,
            domain: FederationDomain,
            endpoint: PublicEndpoint,
            version: Long,
            file: KeyFile,
        ): OwnKeys {
            if (file.exists()) {
                throw InstanceKeyException(
                    "The file ${file.path} has a key, and the database has none. Restore the database that belongs to the key. When " +
                        "no backup has it, keep the identity with the command \"accept-key\". For a new identity, move the file to another place.",
                )
            }
            val key = InstanceKey.generate()
            file.writeNext(key)
            database.write { StoredKeys.insert(key.publicKey, signature = null, OwnKeyState.CURRENT) }
            file.promoteNext()
            log.info("The instance {} has the new key {} in {}. Save this file.", domain, key.publicKey.id, file.path)
            return OwnKeys(database, domain, endpoint, version, file, key, next = null)
        }

        /**
         * Returns the number of the endpoint. Each start makes it at least the current time. After the restore of a backup, the other instances
         * can know a higher number than the backup, and the service can't see that. The time is after each number that it used before.
         */
        private fun saveEndpoint(endpoint: PublicEndpoint, now: Instant): Long {
            val text = "${endpoint.host}:${endpoint.port}"
            val row = InstanceTable.selectAll().single()
            val stored = row[InstanceTable.endpointsVersion]
            // Another endpoint needs a higher number also when the clock went back.
            val version = maxOf(if (row[InstanceTable.endpoint] == text) stored else stored + 1, now.epochSeconds)
            InstanceTable.update {
                it[InstanceTable.endpoint] = text
                it[endpointsVersion] = version
            }
            return version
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
