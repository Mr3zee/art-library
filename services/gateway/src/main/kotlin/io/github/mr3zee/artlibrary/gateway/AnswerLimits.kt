package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.application
import io.ktor.server.response.respondBytesWriter
import io.ktor.utils.io.writeFully
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

private const val UNIT_BYTES = 1024 * 1024

/** The memory of an answer before its size is known. Most libraries are smaller. */
private const val START_UNITS = 16

private const val WRITE_BYTES = 64 * 1024

/**
 * Limits the complete libraries that the gateway holds in memory until the browsers read them. An answer that gets no place
 * or no memory in [maxWait] ends with 503.
 *
 * @param memoryMib the memory in MiB for all answers together. An answer that is larger gets all of it.
 * @param answersPerAccount the answers of one account at the same time, for example in several tabs
 */
internal class AnswerLimits(
    private val memoryMib: Int = (Runtime.getRuntime().maxMemory() / 4 / UNIT_BYTES).coerceIn(64, 1024).toInt(),
    private val answersPerAccount: Int = 4,
    private val maxWait: Duration = 5.seconds,
) {
    private val memory = Semaphore(memoryMib)

    /** One answer at a time takes its units. So two answers never hold a part each and wait for the other one. */
    private val queue = Mutex()

    private val accounts = mutableMapOf<String, Account>()

    private inner class Account {
        val places = Semaphore(answersPerAccount)

        /** The answers that run or wait. The entry disappears with the last one. */
        var users = 0
    }

    /** The memory is free after [use]. */
    suspend fun <T> withAnswerOf(accountId: String, use: suspend (Reservation) -> T): T {
        val account = synchronized(accounts) { accounts.getOrPut(accountId, ::Account).also { it.users++ } }
        val reservation = Reservation()
        var hasPlace = false
        try {
            waitForTurn {
                account.places.acquire()
                hasPlace = true
            }
            if (!hasPlace) busy()
            reservation.resizeTo(START_UNITS)
            return use(reservation)
        } finally {
            reservation.shrinkTo(0)
            if (hasPlace) account.places.release()
            synchronized(accounts) { if (--account.users == 0) accounts -= accountId }
        }
    }

    inner class Reservation {
        // A property and not a result, so a time limit at any moment loses no unit.
        private var units = 0

        suspend fun resizeToBytes(bytes: Int) = resizeTo((bytes + UNIT_BYTES - 1) / UNIT_BYTES)

        internal suspend fun resizeTo(units: Int) {
            val needed = units.coerceAtMost(memoryMib)
            if (needed > this.units) waitForTurn {
                queue.withLock {
                    while (this.units < needed) {
                        memory.acquire()
                        this.units++
                    }
                }
            }
            if (this.units < needed) busy()
            shrinkTo(needed)
        }

        internal fun shrinkTo(units: Int) {
            while (this.units > units) {
                memory.release()
                this.units--
            }
        }
    }

    private suspend fun waitForTurn(acquire: suspend () -> Unit) {
        withTimeoutOrNull(minOf(maxWait, timeLeft())) { acquire() }
    }

    private fun busy(): Nothing = throw ApiException(
        HttpStatusCode.ServiceUnavailable,
        ApiErrorCode.SERVICE_UNAVAILABLE,
        defaultMessage(ApiErrorCode.SERVICE_UNAVAILABLE),
    )
}

/** Sends the JSON of a complete library. [limits] includes the calls to the services in [read]. */
internal suspend inline fun <reified T> ApplicationCall.respondLibrary(
    limits: AnswerLimits,
    crossinline read: suspend () -> T,
) = limits.withAnswerOf(accountId) { memory ->
    val json = apiJson.encodeToString(read()).encodeToByteArray()
    memory.resizeToBytes(json.size)
    respondWithin(application.timeLimits.answer, json)
}

/**
 * Returns after the browser read the answer, except for the last part of at most about 1 MiB in the buffers. A browser that
 * needs more time than [limit] loses the connection.
 */
internal suspend fun ApplicationCall.respondWithin(limit: Duration, json: ByteArray) {
    withTimeoutOrNull(limit) {
        respondBytesWriter(ContentType.Application.Json, contentLength = json.size.toLong()) {
            for (start in json.indices step WRITE_BYTES) {
                writeFully(json, start, minOf(start + WRITE_BYTES, json.size))
                flush()
            }
        }
    } ?: closeConnection()
}
