package io.github.mr3zee.artlibrary.catalog.core

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import java.util.concurrent.ConcurrentHashMap

/**
 * Runs one block at a time for each key. A call with the key of a running block waits for the result of that
 * block. The block runs in [scope], so it continues when a caller stops waiting.
 */
internal class SingleFlight<K : Any, T>(private val scope: CoroutineScope) {
    private val running = ConcurrentHashMap<K, Deferred<T>>()

    suspend fun run(key: K, block: suspend () -> T): T {
        // Keeps the trace of the caller.
        val context = currentCoroutineContext().minusKey(Job)
        val flight = running.computeIfAbsent(key) {
            scope.async(context, CoroutineStart.LAZY) { block() }
        }
        flight.invokeOnCompletion { running.remove(key, flight) }
        // Without this line, a caller that is already canceled leaves a flight that never starts.
        flight.start()
        return flight.await()
    }
}
