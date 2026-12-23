package io.github.mr3zee.artlibrary.catalog.cover

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds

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
    suspend fun convert(
        content: ByteArray,
        contentType: String,
        timeLimit: Duration,
        inBackground: Boolean = false,
    ): CoverImage? = run(timeLimit, inBackground) { convert(content, contentType) }

    /**
     * Runs another conversion with the rules of [convert].
     *
     * @param inBackground starts only when no other conversion runs or waits. [timeLimit] doesn't include this wait.
     */
    suspend fun <T : Any> run(timeLimit: Duration, inBackground: Boolean = false, conversion: suspend () -> T): T? {
        val started = CompletableDeferred<Unit>()
        val running = scope.async(Dispatchers.Default) {
            if (inBackground) while (!mutex.tryLock()) delay(IDLE_CHECK) else mutex.lock()
            started.complete(Unit)
            try {
                conversion()
            } finally {
                mutex.unlock()
            }
        }
        try {
            if (inBackground) started.await()
            return withTimeoutOrNull(timeLimit) { running.await() }
        } finally {
            running.cancel()
        }
    }

    private companion object {
        val IDLE_CHECK = 100.milliseconds
    }
}
