package io.github.mr3zee.artlibrary.federation

import kotlin.time.Duration
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import org.slf4j.LoggerFactory

/** The jobs of the service that no call starts. */
internal class Background : AutoCloseable {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** Starts the next run of a job at once. */
    class Signal {
        internal val channel = Channel<Unit>(Channel.CONFLATED)

        fun send() {
            channel.trySend(Unit)
        }
    }

    /**
     * Runs [action] now, after each [signal], and [interval] after the last run. A failure doesn't stop the job.
     *
     * @param canOverlap the next run doesn't wait for the end of this one
     */
    fun repeat(name: String, interval: Duration, signal: Signal = Signal(), canOverlap: Boolean = false, action: suspend () -> Unit) {
        scope.launch {
            while (true) {
                if (canOverlap) launch { run(name, interval, action) } else run(name, interval, action)
                withTimeoutOrNull(interval) { signal.channel.receive() }
            }
        }
    }

    private suspend fun run(name: String, interval: Duration, action: suspend () -> Unit) {
        try {
            action()
        } catch (e: Exception) {
            // The timeout of a call is also a CancellationException, and it doesn't end the job.
            currentCoroutineContext().ensureActive()
            log.warn("The job \"{}\" failed. The next run starts in {}.", name, interval, e)
        }
    }

    override fun close() = runBlocking { scope.coroutineContext.job.cancelAndJoin() }

    private companion object {
        val log = LoggerFactory.getLogger(Background::class.java)
    }
}
