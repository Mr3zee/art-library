package io.github.mr3zee.artlibrary.common.federation

import org.slf4j.LoggerFactory
import java.time.Instant
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit
import kotlin.time.Duration

/** The time for signatures, limits, and timers. A test replaces it. */
internal interface FederationClock {
    /** The time of day, only for signatures. An administrator can change it. */
    fun now(): Instant

    /** The time since any fixed moment. It never goes back. */
    fun nanoTime(): Long

    /** Runs [task] one time after [delay]. The task must be short. The result cancels it. */
    fun schedule(delay: Duration, task: () -> Unit): () -> Unit

    object System : FederationClock {
        private val log = LoggerFactory.getLogger(FederationClock::class.java)
        private val timers = ScheduledThreadPoolExecutor(1) { task ->
            Thread(task, "federation-timers").apply { isDaemon = true }
        }.apply { removeOnCancelPolicy = true }

        override fun now(): Instant = Instant.now()
        override fun nanoTime(): Long = java.lang.System.nanoTime()

        override fun schedule(delay: Duration, task: () -> Unit): () -> Unit {
            val timer = timers.schedule(
                {
                    try {
                        task()
                    } catch (e: Exception) {
                        log.error("A timer failed", e)
                    }
                },
                delay.inWholeNanoseconds, TimeUnit.NANOSECONDS,
            )
            return { timer.cancel(false) }
        }
    }
}
