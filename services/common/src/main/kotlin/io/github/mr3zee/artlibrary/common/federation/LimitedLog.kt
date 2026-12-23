package io.github.mr3zee.artlibrary.common.federation

import org.slf4j.Logger
import kotlin.time.Duration.Companion.minutes

/** Writes at most 10 entries in 1 minute. A stranger can cause any number of errors, and they must not fill the disk. */
internal class LimitedLog(private val log: Logger, clock: FederationClock) {
    private val entries = RateLimiter<Unit>(10, 1.minutes, clock)

    fun write(entry: Logger.() -> Unit) {
        if (entries.tryAcquire(Unit) == null) log.entry()
    }
}
