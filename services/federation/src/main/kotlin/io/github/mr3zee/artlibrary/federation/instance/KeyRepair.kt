package io.github.mr3zee.artlibrary.federation.instance

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument.SignedKey
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.federation.ChangeLock
import io.github.mr3zee.artlibrary.federation.instance.OwnKeys.Companion.promoteOrLog
import io.github.mr3zee.artlibrary.federation.peers.PeerStore
import java.nio.file.Path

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
     * Gives the instance a new key without a proof by the old one. The document then has only the new key.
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
        val copies = file.keepCopies(withNext = true)
        file.writeNext(key)
        replaceKeys(listOf(SignedKey(key.publicKey, signature = null)))
        file.promoteOrLog()
        Result.Done(Changed(key.publicKey, copies))
    }

    /**
     * Stores the public key of the file, when the database is older than the file. It needs one of these proofs, in this order:
     * the database has the key as the next key, the published document has it, or the administrator confirms its ID.
     *
     * @param loadPublished loads the document of the own domain. While the service is stopped, only a static web server has it.
     */
    suspend fun acceptKey(confirmedKeyId: String?, loadPublished: suspend () -> DocumentLoad): Result {
        val stored = database.query { StoredKeys.read() }
        val current = stored.current
        val found = listOfNotNull(file.readAny(), file.readAnyNext()).map { it.publicKey }.distinct()
        if (found.isEmpty()) throw InstanceKeyException("The file ${file.path} is missing or has no valid key. Restore the file from the backup.")

        val next = stored.next
        if (next != null && next in found) {
            // With the current key, this is a normal rotation, and the service continues it.
            return if (current in found) Result.NotNeeded else accept(next, stored.chain)
        }
        val candidates = found.filter { it != current && !stored.isReplaced(it) }
        if (candidates.isEmpty()) {
            if (current in found) return Result.NotNeeded
            throw InstanceKeyException(
                "The file ${file.path} has the key ${found.first().id}, which a rotation replaced. Other instances never accept it again. " +
                    "Restore a newer file, or use the command \"new-identity\".",
            )
        }
        val load = loadPublished()
        val document = (load as? DocumentLoad.Loaded)?.document
        if (document != null && document.currentKey in candidates) return accept(document.currentKey, document.signedKeys)

        val confirmed = candidates.find { it.id == confirmedKeyId }
        if (confirmed != null) return accept(confirmed, listOf(SignedKey(confirmed, signature = null)))
        val reason = when (load) {
            is DocumentLoad.Loaded -> "The published document has another key: ${load.document.currentKey.id}."
            is DocumentLoad.Failed ->
                "No document is published at the moment (${load.problem}). This is normal when this instance makes its document itself."
        }
        return Result.Refused(NotConfirmed(candidates.first().id, reason))
    }

    private suspend fun accept(key: InstancePublicKey, chain: List<SignedKey>): Result = changes.withLock {
        val isInFile = file.read(key) != null
        val copies = if (isInFile) emptyList() else file.keepCopies(withNext = false)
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
