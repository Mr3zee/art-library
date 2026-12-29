package io.github.mr3zee.artlibrary.sync

import kotlin.uuid.Uuid
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** The rules of [ImportStore] without a database. The tests of the store run with this one and with the real one. */
class InMemoryImportStore : ImportStore {
    private val mutex = Mutex()
    private val sources = mutableMapOf<Pair<Uuid, SourceKind>, ImportSource>()

    override suspend fun find(accountId: Uuid, kind: SourceKind): ImportSource? = mutex.withLock { sources[accountId to kind] }

    override suspend fun change(accountId: Uuid, kind: SourceKind, block: (ImportSource) -> ImportSource): ImportSource = mutex.withLock {
        block(sources[accountId to kind] ?: ImportSource(Uuid.random(), kind)).also { sources[accountId to kind] = it }
    }
}
