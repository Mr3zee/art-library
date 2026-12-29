package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.common.SafeMessage
import kotlin.time.Instant
import kotlin.uuid.Uuid

/** The account was deleted while the call ran. */
class NoAccountException : Exception("This account doesn't exist."), SafeMessage

/** Keeps the sources of all accounts. Each function needs the account, so no call reaches the source of another one. */
interface ImportStore {
    /** Returns `null` before the first import. */
    suspend fun find(accountId: Uuid, kind: SourceKind): ImportSource?

    /**
     * Stores what [block] returns, completely or not at all. [block] gets a new source before the first import. A second change of the same source waits,
     * so one source has one run at a time.
     *
     * [block] only computes: it runs while the store holds the source.
     *
     * @throws NoAccountException after [deleteAccount], also when the call started before it
     */
    suspend fun change(accountId: Uuid, kind: SourceKind, block: (ImportSource) -> ImportSource): ImportSource

    /** Deletes everything of the account. A second call has no effect. The store remembers the ID until [forgetDeletedUntil]. */
    suspend fun deleteAccount(accountId: Uuid, now: Instant)

    suspend fun forgetDeletedUntil(time: Instant)
}
