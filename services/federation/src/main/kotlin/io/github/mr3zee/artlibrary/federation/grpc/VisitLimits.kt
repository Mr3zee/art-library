package io.github.mr3zee.artlibrary.federation.grpc

import kotlin.time.Duration
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

private const val UNIT_BYTES = 1024 * 1024

/** The memory of a visit before the size of its room is known. */
private const val START_BYTES = MAX_ROOM_BYTES

/** The visits of one account at the same time, for example in two tabs. */
internal const val MAX_VISITS_PER_ACCOUNT = 2

/**
 * Limits the memory of all visits together, and the visits of one account. A visit waits for its place for at most
 * [maxWait]. Then it ends with UNAVAILABLE.
 *
 * @param memoryMib the memory for all visits.
 */
internal class VisitLimits(private val memoryMib: Int, private val maxWait: Duration) {
    private val memory = Semaphore(memoryMib)

    /** One visit at a time takes its units. So two new visits never hold a part each and wait for the other one. */
    private val queue = Mutex()

    private val accounts = mutableMapOf<String, Account>()

    private class Account {
        val visits = Semaphore(MAX_VISITS_PER_ACCOUNT)

        /** The visits that run or wait. The entry disappears with the last one. */
        var users = 0
    }

    suspend fun <T> withVisitOf(accountId: String, visit: suspend () -> T): T {
        val account = synchronized(accounts) { accounts.getOrPut(accountId, ::Account).also { it.users++ } }
        var hasPlace = false
        try {
            withTimeoutOrNull(maxWait) {
                account.visits.acquire()
                hasPlace = true
            }
            if (!hasPlace) busy()
            return visit()
        } finally {
            if (hasPlace) account.visits.release()
            synchronized(accounts) { if (--account.users == 0) accounts -= accountId }
        }
    }

    /** Reserves [START_BYTES] until the end of [use]. */
    suspend fun <T> withMemory(use: suspend (Reservation) -> T): T {
        val reservation = Reservation()
        try {
            reservation.resizeTo(START_BYTES)
            return use(reservation)
        } finally {
            reservation.shrinkTo(0)
        }
    }

    inner class Reservation {
        // A property and not a result, so a time limit at any moment loses no unit.
        private var units = 0

        /** Reserves more memory, or gives a part back. A room that is larger than the complete budget gets all of it. */
        suspend fun resizeTo(bytes: Long) {
            val needed = units(bytes).coerceAtMost(memoryMib)
            withTimeoutOrNull(maxWait) {
                if (needed > units) queue.withLock {
                    while (units < needed) {
                        memory.acquire()
                        units++
                    }
                }
            }
            if (units < needed) busy()
            shrinkTo(needed)
        }

        internal fun shrinkTo(units: Int) {
            while (this.units > units) {
                memory.release()
                this.units--
            }
        }
    }

    private fun units(bytes: Long): Int = ((bytes + UNIT_BYTES - 1) / UNIT_BYTES).toInt()

    private fun busy(): Nothing = throw GrpcStatusCode.UNAVAILABLE.asException("Too many visits run at the moment.")
}
