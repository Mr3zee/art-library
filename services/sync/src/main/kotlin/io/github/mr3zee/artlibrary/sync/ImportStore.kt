package io.github.mr3zee.artlibrary.sync

import kotlin.uuid.Uuid
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Keeps the sources of all accounts. Each function needs the account, so no call reaches the source of another one. */
interface ImportStore {
    /** Returns `null` before the first import. */
    suspend fun find(accountId: Uuid, kind: SourceKind): ImportSource?

    /**
     * Stores what [block] returns, completely or not at all. [block] gets a new source before the first import. A second change of the same source waits,
     * so one source has one run at a time.
     */
    suspend fun change(accountId: Uuid, kind: SourceKind, block: (ImportSource) -> ImportSource): ImportSource
}

/** Forgets everything at the end of the process. The database of the `sync` service takes its place, with the tables of `docs/import-sync.md`. */
class InMemoryImportStore : ImportStore {
    private val mutex = Mutex()
    private val sources = mutableMapOf<Pair<Uuid, SourceKind>, ImportSource>()

    override suspend fun find(accountId: Uuid, kind: SourceKind): ImportSource? = mutex.withLock { sources[accountId to kind] }

    override suspend fun change(accountId: Uuid, kind: SourceKind, block: (ImportSource) -> ImportSource): ImportSource = mutex.withLock {
        block(sources[accountId to kind] ?: ImportSource(Uuid.random(), kind)).also { sources[accountId to kind] = it }
    }
}
