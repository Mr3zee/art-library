package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.catalog.storage.UnusedCoverRepository
import kotlin.time.Clock
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours

/**
 * Deletes the pictures that a reader replaced, or uploaded and never saved.
 *
 * A picture goes one day after the reader stopped to use it, and not at once:
 * - A new picture belongs to no record until the reader saves the card.
 * - An export of the own data reads the pictures for some minutes after it made their list.
 */
internal class UnusedCovers(private val repository: UnusedCoverRepository, private val clock: Clock = Clock.System) {
    /** Runs until the coroutine ends. */
    suspend fun cleanUp() = WorkLoop("The removal of the unused covers").run {
        sweep()
        INTERVAL
    }

    suspend fun sweep() {
        val now = clock.now()
        repository.mark(now)
        do {
            val hasMore = repository.deleteUntil(now - WAIT)
        } while (hasMore)
    }

    private companion object {
        val WAIT = 1.days
        val INTERVAL = 1.hours
    }
}
