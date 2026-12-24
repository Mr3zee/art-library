package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.application
import io.ktor.server.response.header
import io.ktor.server.response.respond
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
 * All answers of one account together get at most half of the memory. An answer that is larger counts as this half.
 *
 * An answer that waits for the memory of its final size holds no memory here, but its JSON is already complete. So the
 * number of answers without their final memory has its own limit.
 *
 * @param memoryMib the memory in MiB for all answers together
 * @param answersPerAccount the answers of one account at the same time, for example in several tabs
 */
internal class AnswerLimits(
    memoryMib: Int = (Runtime.getRuntime().maxMemory() / 4 / UNIT_BYTES).coerceIn(64, 1024).toInt(),
    private val answersPerAccount: Int = 4,
    private val maxWait: Duration = 5.seconds,
) {
    private val memory = Budget(memoryMib)

    /** The answers without the memory for their final size. */
    private val maxStarts = (memoryMib / START_UNITS).coerceAtLeast(1)
    private val starts = Budget(maxStarts)
    private val unitsPerAccount = (memoryMib / 2).coerceAtLeast(1)
    private val accounts = mutableMapOf<String, Account>()

    internal inner class Account {
        val places = Semaphore(answersPerAccount)
        val memory = Budget(unitsPerAccount)

        /** Half, so the waiting answers of one account don't stop the other accounts. */
        val starts = Budget((maxStarts / 2).coerceAtLeast(1))

        /** The answers that run or wait. The entry disappears with the last one. */
        var users = 0
    }

    /** The memory is free after [use]. */
    suspend fun <T> withAnswerOf(accountId: String, use: suspend (Reservation) -> T): T {
        val account = synchronized(accounts) { accounts.getOrPut(accountId, ::Account).also { it.users++ } }
        val reservation = Reservation(account)
        var hasPlace = false
        try {
            waitForTurn {
                account.places.acquire()
                hasPlace = true
            }
            if (!hasPlace) busy()
            reservation.start()
            return use(reservation)
        } finally {
            reservation.free()
            if (hasPlace) account.places.release()
            synchronized(accounts) { if (--account.users == 0) accounts -= accountId }
        }
    }

    inner class Reservation internal constructor(account: Account) {
        private val ofAccount = account.memory.Part()
        private val ofAll = memory.Part()
        private val startOfAccount = account.starts.Part()
        private val startOfAll = starts.Part()

        internal suspend fun start() {
            waitForTurn {
                startOfAccount.growTo(1)
                startOfAll.growTo(1)
            }
            if (startOfAll.units == 0) busy()
            resizeTo(START_UNITS)
        }

        /** Call it one time, with the final size of the answer. */
        suspend fun resizeToBytes(bytes: Int) {
            resizeTo((bytes + UNIT_BYTES - 1) / UNIT_BYTES)
            endStart()
        }

        private fun endStart() {
            startOfAll.shrinkTo(0)
            startOfAccount.shrinkTo(0)
        }

        internal fun free() {
            shrinkTo(0)
            endStart()
        }

        private suspend fun resizeTo(units: Int) {
            val needed = units.coerceAtMost(unitsPerAccount)
            if (needed > ofAll.units) {
                // An answer that waits must hold no memory. Otherwise two answers can wait for the memory of each other.
                shrinkTo(0)
                waitForTurn {
                    // The account comes first, so an account without free memory doesn't stop the queue of all accounts.
                    ofAccount.growTo(needed)
                    ofAll.growTo(needed)
                }
                if (ofAll.units < needed) busy()
            }
            shrinkTo(needed)
        }

        private fun shrinkTo(units: Int) {
            ofAll.shrinkTo(units)
            ofAccount.shrinkTo(units)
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

/** An amount of memory in units. */
internal class Budget(size: Int) {
    private val free = Semaphore(size)

    /** Only the first part in the queue holds units while it waits for more. */
    private val queue = Mutex()

    inner class Part {
        // A property and not a result, so a time limit at any moment loses no unit.
        var units = 0
            private set

        suspend fun growTo(units: Int) = queue.withLock {
            while (this.units < units) {
                free.acquire()
                this.units++
            }
        }

        fun shrinkTo(units: Int) {
            while (this.units > units) {
                free.release()
                this.units--
            }
        }
    }
}

/**
 * Sends the JSON of a complete library. [limits] includes the calls to the services in [read].
 *
 * @param tagged true: the answer has a tag, and a client that sends the tag of the same JSON gets 304. Only for the own library: a visit
 * has its own version, and no answer about a friend has a tag.
 */
internal suspend inline fun <reified T> ApplicationCall.respondLibrary(
    limits: AnswerLimits,
    tagged: Boolean = false,
    crossinline read: suspend () -> T,
) = limits.withAnswerOf(accountId) { memory ->
    val json = apiJson.encodeToString(read()).encodeToByteArray()
    val tag = if (tagged) contentTag(json) else null
    if (tag != null) response.header(HttpHeaders.ETag, "W/$tag")
    if (tag != null && hasCopyOf(tag)) {
        respond(HttpStatusCode.NotModified)
    } else {
        memory.resizeToBytes(json.size)
        allowCompression()
        respondWithin(application.timeLimits.answer, json)
    }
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
