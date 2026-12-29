package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.common.callBackend
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.Wing as LibraryWing
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.slf4j.LoggerFactory

/**
 * The wings that this instance has. `library` has the setting, and this service asks for it. It keeps the last answer, because each question of another
 * instance needs it, and such a question must not cause a call.
 */
internal class InstanceWings(private val accounts: AccountService) : AutoCloseable {
    /** Each instance has the books, so this value is right without an answer of `library`. */
    @Volatile
    var open: Set<Wing> = setOf(Wing.BOOKS)
        private set
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** The first question is before the return, so a restart doesn't close a wing for the friends when `library` runs. */
    fun start() {
        var isKnown = runBlocking { ask() }
        scope.launch {
            while (true) {
                // The setting changes only with a restart of `library`.
                delay(if (isKnown) 1.minutes else 2.seconds)
                isKnown = ask()
            }
        }
    }

    private suspend fun ask(): Boolean = try {
        open = callBackend(timeLimit = 2.seconds) { accounts.getInstanceInfo(GetInstanceInfoRequest {}) }.wings.mapNotNull { it.toDomain() }.toSet()
        true
    } catch (e: Exception) {
        // The timeout of a call is also a CancellationException.
        currentCoroutineContext().ensureActive()
        log.debug("`library` doesn't tell which wings the instance has", e)
        false
    }

    private fun LibraryWing.toDomain(): Wing? = when (this) {
        LibraryWing.BOOKS -> Wing.BOOKS
        LibraryWing.VIDEO -> Wing.VIDEO
        LibraryWing.GAMES -> Wing.GAMES
        LibraryWing.UNSPECIFIED, is LibraryWing.UNRECOGNIZED -> null
    }

    override fun close() = scope.cancel()

    private companion object {
        val log = LoggerFactory.getLogger(InstanceWings::class.java)
    }
}
