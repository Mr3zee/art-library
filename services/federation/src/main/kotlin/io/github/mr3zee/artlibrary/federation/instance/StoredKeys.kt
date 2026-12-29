package io.github.mr3zee.artlibrary.federation.instance

import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument.SignedKey
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.common.federation.KeyRotation
import io.github.mr3zee.artlibrary.federation.InstanceKeyTable
import io.github.mr3zee.artlibrary.federation.ReplacedKeyTable
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.jdbc.deleteAll
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll

/** The public keys in the database. The oldest key is first. */
internal class StoredKeys(private val rows: List<Pair<SignedKey, OwnKeyState>>) {
    val hasMark: Boolean get() = rows.any { it.second == OwnKeyState.CURRENT }

    /**
     * `null` when the database has no key. Older versions could finish a rotation two times. Then no key has the mark, and the newest old key
     * is the current one.
     */
    val current: InstancePublicKey? get() = (find(OwnKeyState.CURRENT) ?: find(OwnKeyState.OLD))?.key

    val next: InstancePublicKey? get() = find(OwnKeyState.NEXT)?.key

    /** All keys with their proofs. A next key is the last one, and the current key signed it. */
    val chain: List<SignedKey> get() = rows.map { it.first }

    /** The current key signed the next one. Otherwise somebody else can have written the row. */
    fun provesNext(domain: FederationDomain): Boolean {
        val next = find(OwnKeyState.NEXT) ?: return false
        return isSigned(domain, current ?: return false, next)
    }

    /**
     * The keys of the database and then the ones of the published [document] that follow the current key. Returns `null` when the document
     * doesn't have the current key: then nothing links it to this database.
     */
    fun chainTo(document: InstanceDocument): List<SignedKey>? {
        val published = document.signedKeys
        val index = published.indexOfFirst { it.key == current }
        if (index == -1) return null
        return rows.filter { it.second != OwnKeyState.NEXT }.map { it.first } + published.drop(index + 1)
    }

    private fun isSigned(domain: FederationDomain, before: InstancePublicKey, after: SignedKey): Boolean =
        after.signature?.let { KeyRotation.isSigned(domain, before, after.key, it) } == true

    private fun find(state: OwnKeyState): SignedKey? = rows.lastOrNull { it.second == state }?.first

    companion object {
        /** Needs a transaction. It names its columns, because `backup-keys` also reads a database without the last migrations. */
        fun read() = StoredKeys(
            InstanceKeyTable.select(InstanceKeyTable.publicKey, InstanceKeyTable.signature, InstanceKeyTable.state).orderBy(InstanceKeyTable.position, SortOrder.ASC).map {
                SignedKey(it[InstanceKeyTable.publicKey].toKey(), it[InstanceKeyTable.signature]) to it[InstanceKeyTable.state]
            },
        )

        /**
         * Deletes all keys and stores [chain]. Its last key is the current one, and nobody confirmed its backup. All other keys end for good.
         * Needs a transaction.
         *
         * A key without a proof must be the first one. With an older key before it, the document of this instance isn't valid.
         */
        fun replaceWith(chain: List<SignedKey>) {
            endForGood((read().chain + chain).map { it.key } - chain.last().key)
            InstanceKeyTable.deleteAll()
            chain.forEachIndexed { index, signed ->
                insert(signed.key, signed.signature, if (index == chain.lastIndex) OwnKeyState.CURRENT else OwnKeyState.OLD)
            }
        }

        /** The keys that can never be the current one again. Needs a transaction. */
        fun readReplaced(): Set<InstancePublicKey> = ReplacedKeyTable.selectAll().map { it[ReplacedKeyTable.publicKey].toKey() }.toSet()

        /** Needs a transaction. */
        fun endForGood(keys: Collection<InstancePublicKey>) = keys.toSet().forEach { key ->
            ReplacedKeyTable.insertIgnore { it[publicKey] = key.toByteArray() }
        }

        fun insert(key: InstancePublicKey, signature: ByteArray?, state: OwnKeyState) {
            InstanceKeyTable.insert {
                it[publicKey] = key.toByteArray()
                it[InstanceKeyTable.signature] = signature
                it[InstanceKeyTable.state] = state
            }
        }
    }
}
