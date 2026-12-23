package io.github.mr3zee.artlibrary.federation.instance

import io.github.mr3zee.artlibrary.common.federation.InstanceDocument.SignedKey
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.federation.InstanceKeyTable
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.jdbc.deleteAll
import org.jetbrains.exposed.v1.jdbc.insert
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

    fun isReplaced(key: InstancePublicKey): Boolean = key != current && rows.any { it.first.key == key && it.second == OwnKeyState.OLD }

    private fun find(state: OwnKeyState): SignedKey? = rows.lastOrNull { it.second == state }?.first

    companion object {
        /** Needs a transaction. */
        fun read() = StoredKeys(
            InstanceKeyTable.selectAll().orderBy(InstanceKeyTable.position, SortOrder.ASC).map {
                SignedKey(it[InstanceKeyTable.publicKey].toKey(), it[InstanceKeyTable.signature]) to it[InstanceKeyTable.state]
            },
        )

        /**
         * Deletes all keys and stores [chain]. Its last key is the current one, and nobody confirmed its backup. Needs a transaction.
         *
         * A key without a proof must be the first one. With an older key before it, the document of this instance isn't valid.
         */
        fun replaceWith(chain: List<SignedKey>) {
            InstanceKeyTable.deleteAll()
            chain.forEachIndexed { index, signed ->
                insert(signed.key, signed.signature, if (index == chain.lastIndex) OwnKeyState.CURRENT else OwnKeyState.OLD)
            }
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
