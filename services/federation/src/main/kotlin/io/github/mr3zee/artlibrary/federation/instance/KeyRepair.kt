package io.github.mr3zee.artlibrary.federation.instance

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument.SignedKey
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.federation.ChangeLock
import io.github.mr3zee.artlibrary.federation.InstanceKeyTable
import io.github.mr3zee.artlibrary.federation.instance.OwnKeys.Companion.lostNext
import io.github.mr3zee.artlibrary.federation.instance.OwnKeys.Companion.promoteOrLog
import io.github.mr3zee.artlibrary.federation.peers.PeerStore
import java.nio.file.Path
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.deleteWhere

/**
 * The changes of the own key that only the administrator of the server can start, while the service is stopped. No route has them. "Restore"
 * in `docs/backup.md` says when each one is necessary.
 *
 * A stop at any time leaves a state in which the service starts, or in which the same command works again.
 */
internal class KeyRepair(private val database: ServiceDatabase, private val file: KeyFile) {
    private val changes = ChangeLock()

    /** @property copies the files that had other keys. The administrator deletes them. */
    class Changed(val key: InstancePublicKey, val copies: List<Path>)

    /** Nothing changed. The caller must show what happens and ask for [keyId]. */
    class NotConfirmed(val keyId: String, val reason: String)

    sealed interface Result {
        class Done(val changed: Changed) : Result
        class Refused(val question: NotConfirmed) : Result
        data object NotNeeded : Result
    }

    /**
     * Gives the instance a new key without a proof by the old one. The document then has only the new key. The old keys end for good, so
     * [acceptKey] never takes one of them.
     *
     * @param confirmedKeyId the current key. So the same command does nothing when it runs a second time.
     */
    suspend fun newIdentity(confirmedKeyId: String?): Result = changes.withLock {
        val current = database.query { StoredKeys.read() }.current
            ?: throw InstanceKeyException("The database has no instance key, so there is no identity to replace. Start the service: it creates a key.")
        if (confirmedKeyId != current.id) {
            return@withLock Result.Refused(NotConfirmed(current.id, "Each friend on another instance must confirm the new key."))
        }
        val key = InstanceKey.generate()
        val copies = listOfNotNull(file.keepCopy(), file.writeNext(key))
        replaceKeys(listOf(SignedKey(key.publicKey, signature = null)))
        file.promoteOrLog()
        Result.Done(Changed(key.publicKey, copies))
    }

    /**
     * Stores the public key of the file, when the database is older than the file. The key needs a link to the database: the current key
     * signed the way to it, in the database or in the published document. A document alone is no proof, because everybody who controls the
     * web host can write it. Without a link, the administrator must confirm the ID.
     *
     * @param loadPublished loads the document of [domain]. While the service is stopped, only a static web server has it.
     * @throws InstanceKeyException when no key of the files can become the current one
     */
    suspend fun acceptKey(domain: FederationDomain, confirmedKeyId: String?, loadPublished: suspend () -> DocumentLoad): Result {
        val (stored, replaced) = database.query { StoredKeys.read() to StoredKeys.readReplaced() }
        val (current, next) = stored.current to stored.next
        val found = listOfNotNull(file.readAny(), file.readAnyNext()).map { it.publicKey }.distinct()
        if (found.isEmpty()) throw InstanceKeyException("The file ${file.path} is missing or has no valid key. Restore the file from the backup.")

        val serviceStarts = current in found && (next == null || file.readNext(next) != null)
        if (next != null && next in found && stored.provesNext(domain)) {
            // With the current key, this is a normal rotation, and the service continues it.
            return if (serviceStarts) Result.NotNeeded else accept(next, stored.chain)
        }
        val candidates = found.filter { it != current && it !in replaced }
        if (candidates.isEmpty()) {
            if (serviceStarts) return Result.NotNeeded
            if (current in found && next != null) throw InstanceKeyException(lostNext(next, file))
            throw InstanceKeyException(
                "The file ${file.path} has the key ${found.first().id}, which this instance replaced. Other instances never accept it again. " +
                    "Restore a newer file, or use the command \"new-identity\".",
            )
        }
        val load = loadPublished()
        val document = (load as? DocumentLoad.Loaded)?.document
        if (document != null && document.currentKey in candidates) stored.chainTo(document)?.let { return accept(document.currentKey, it) }

        val confirmed = candidates.find { it.id == confirmedKeyId }
        if (confirmed != null) return accept(confirmed, listOf(SignedKey(confirmed, signature = null)))
        val reason = when {
            document != null && document.currentKey in candidates ->
                "The published document has this key, but the key of the database didn't sign it. Somebody else can have written the document."
            document != null -> "The published document has another key: ${document.currentKey.id}."
            else ->
                "No document is published at the moment (${(load as DocumentLoad.Failed).problem}). This is normal when this instance makes its " +
                    "document itself."
        }
        return Result.Refused(NotConfirmed(candidates.first().id, reason))
    }

    /**
     * Ends a rotation whose next key is lost, and keeps the current key. No other instance knows the next key when this instance makes its
     * document itself. A static web server can have shown it already.
     *
     * @param confirmedKeyId the next key
     * @throws InstanceKeyException when no rotation waits, when the next key isn't lost, or when the current key is lost too
     */
    suspend fun cancelRotation(confirmedKeyId: String?, loadPublished: suspend () -> DocumentLoad): Result {
        val stored = database.query { StoredKeys.read() }
        val next = stored.next ?: throw InstanceKeyException("No rotation waits, so nothing changed.")
        val current = checkNotNull(stored.current) { "A rotation needs a current key." }
        if (file.readNext(next) != null || file.read(next) != null) {
            throw InstanceKeyException("The next key ${next.id} isn't lost. Start the service, and it continues the rotation. When it doesn't start, use the command \"accept-key\".")
        }
        if (file.read(current) == null && file.readNext(current) == null) {
            throw InstanceKeyException("The file ${file.path} doesn't have the current key ${current.id}, so the instance can't keep it. Restore the file from the backup.")
        }
        if (confirmedKeyId != next.id) {
            val published = (loadPublished() as? DocumentLoad.Loaded)?.document?.currentKey
            val copy = file.findCopy(next)
            val reason = when {
                copy != null -> "The file $copy has the next key. To continue the rotation, copy it to ${file.path}.next and start the service."
                published == next -> "Your published document has the next key, so other instances can know it. Then only \"new-identity\" helps."
                else -> "The next key is lost."
            }
            return Result.Refused(NotConfirmed(next.id, reason))
        }
        return changes.withLock {
            // It isn't a replaced key: when somebody finds its file and the friends know it, `accept-key` can still use it.
            database.write { InstanceKeyTable.deleteWhere { InstanceKeyTable.state eq OwnKeyState.NEXT } }
            Result.Done(Changed(current, emptyList()))
        }
    }

    private suspend fun accept(key: InstancePublicKey, chain: List<SignedKey>): Result = changes.withLock {
        val isInFile = file.read(key) != null
        val copies = if (isInFile) emptyList() else listOfNotNull(file.keepCopy())
        replaceKeys(chain)
        if (!isInFile) file.promoteOrLog()
        Result.Done(Changed(key, copies))
    }

    private suspend fun replaceKeys(chain: List<SignedKey>) = database.write {
        StoredKeys.replaceWith(chain)
        // The first call of the service to each friend makes the other instance load the document.
        PeerStore.greetAll()
    }

    /**
     * Writes the keys that the database expects to [directory]. During a rotation, these are two files. The service can run.
     *
     * @throws InstanceKeyException when a key is missing, so an administrator never keeps a backup without it
     */
    suspend fun backUp(directory: Path): Pair<InstancePublicKey, List<Path>> {
        while (true) {
            val stored = database.query { StoredKeys.read() }
            val publicKey = stored.current
                ?: throw InstanceKeyException("The database has no instance key. The service creates it at the first start with a domain.")
            val current = file.read(publicKey) ?: file.readNext(publicKey)
            val next = stored.next?.let { file.readNext(it) }
            if (current != null && (next != null || stored.next == null)) return publicKey to file.writeBackup(directory, current, next)
            // The service can end a rotation between the two reads.
            val again = database.query { StoredKeys.read() }
            if (again.current == publicKey && again.next == stored.next) {
                throw InstanceKeyException("The file ${file.path} doesn't have the keys of the database, so this backup would be useless. Start the service, and read its log.")
            }
        }
    }
}
