package io.github.mr3zee.artlibrary.sync

import kotlin.time.Clock
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.slf4j.LoggerFactory

/** Forgets the ID of each deleted account after a day. It runs at the start and then every hour, until [close]. */
internal class DeletedAccounts(private val store: ImportStore, private val clock: Clock) : AutoCloseable {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    init {
        scope.launch {
            while (true) {
                forget()
                delay(INTERVAL)
            }
        }
    }

    private suspend fun forget() {
        try {
            store.forgetDeletedUntil(clock.now() - MEMORY)
        } catch (e: Exception) {
            currentCoroutineContext().ensureActive()
            log.warn("The removal of the deleted accounts failed. The next run starts in an hour.", e)
        }
    }

    override fun close() = runBlocking { scope.coroutineContext.job.cancelAndJoin() }

    private companion object {
        /** Much longer than a call can take. */
        val MEMORY = 1.days
        val INTERVAL = 1.hours
        val log = LoggerFactory.getLogger(DeletedAccounts::class.java)
    }
}
