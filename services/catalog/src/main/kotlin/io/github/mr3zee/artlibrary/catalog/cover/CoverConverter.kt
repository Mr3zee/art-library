package io.github.mr3zee.artlibrary.catalog.cover

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.time.Duration

/** Converts one cover at a time, because a decoder can need more than 100 MB. */
internal class CoverConverter(
    private val scope: CoroutineScope,
    private val convert: (ByteArray, String) -> CoverImage = ::convertCover,
) {
    private val mutex = Mutex()

    /**
     * Returns `null` when [timeLimit] is over. A conversion that didn't start yet never starts then. Nothing can
     * stop a decoder, so a running conversion continues without a caller.
     */
    suspend fun convert(content: ByteArray, contentType: String, timeLimit: Duration): CoverImage? =
        run(timeLimit) { convert(content, contentType) }

    /** Runs another conversion with the rules of [convert]. */
    suspend fun <T : Any> run(timeLimit: Duration, conversion: suspend () -> T): T? {
        val running = scope.async(Dispatchers.Default) { mutex.withLock { conversion() } }
        try {
            return withTimeoutOrNull(timeLimit) { running.await() }
        } finally {
            running.cancel()
        }
    }
}
