package io.github.mr3zee.artlibrary.sync

import kotlin.uuid.Uuid

/** Keeps the sources of all accounts. Each function needs the account, so no call reaches the source of another one. */
interface ImportStore {
    /** Returns `null` before the first import. */
    suspend fun find(accountId: Uuid, kind: SourceKind): ImportSource?

    /**
     * Stores what [block] returns, completely or not at all. [block] gets a new source before the first import. A second change of the same source waits,
     * so one source has one run at a time.
     *
     * [block] only computes: it runs while the store holds the source.
     */
    suspend fun change(accountId: Uuid, kind: SourceKind, block: (ImportSource) -> ImportSource): ImportSource
}
