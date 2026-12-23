package io.github.mr3zee.artlibrary.federation

import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * One change at a time for data with a copy in memory.
 *
 * A canceled caller stops waiting for the lock, but it can't stop a change that started. Otherwise the database has the change, and the
 * copy doesn't: a transaction ends with a commit also when its caller is canceled.
 */
internal class ChangeLock {
    private val mutex = Mutex()

    suspend fun <T> withLock(action: suspend () -> T): T = mutex.withLock { withContext(NonCancellable) { action() } }
}
