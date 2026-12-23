package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.catalog.source.SourceStatusException
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import org.slf4j.LoggerFactory
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

/** Works on a queue in the database until its coroutine ends. One step runs at a time. */
internal class WorkLoop(private val name: String) {
    private val newWork = Channel<Unit>(Channel.CONFLATED)

    /** Call it after a change that adds work. */
    fun wake() {
        newWork.trySend(Unit)
    }

    /** @param step returns the pause before the next step, or `null` when the queue is empty */
    suspend fun run(step: suspend () -> Duration?) {
        while (true) {
            val pause = try {
                step()
            } catch (e: Throwable) {
                currentCoroutineContext().ensureActive()
                // An OutOfMemoryError in one step must not stop the background work until a restart.
                log.error("{} failed. The next attempt is in {}.", name, DATABASE_PAUSE, e)
                DATABASE_PAUSE
            }
            if (pause == null) newWork.receive() else delay(pause)
        }
    }

    private companion object {
        private val log = LoggerFactory.getLogger(WorkLoop::class.java)

        /** The steps handle the failures of the sources, so the usual reason is the database. */
        private val DATABASE_PAUSE = 10.seconds
    }
}

/** The pauses after failures of a source: 10 seconds, then twice as long after each failure, up to 5 minutes. */
internal class Backoff {
    private var next = FIRST

    /** Uses a longer pause when the source asks for it. */
    fun pauseAfter(failure: Throwable, longest: Duration = LONGEST): Duration {
        val pause = minOf(next, longest)
        next = minOf(next * 2, LONGEST)
        val requested = (failure as? SourceStatusException)?.retryAfter ?: Duration.ZERO
        return maxOf(pause, minOf(requested, LONGEST_REQUESTED))
    }

    fun reset() {
        next = FIRST
    }

    private companion object {
        val FIRST = 10.seconds
        val LONGEST = 5.minutes
        val LONGEST_REQUESTED = 15.minutes
    }
}
