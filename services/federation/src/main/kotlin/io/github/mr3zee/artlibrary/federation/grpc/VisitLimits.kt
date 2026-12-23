package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.time.Duration
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

private const val UNIT_BYTES = 1024 * 1024

/** The memory of a visit before the size of its room is known. */
internal const val START_BYTES = MAX_ROOM_BYTES

/** The visits of one account at the same time, for example in two tabs. */
internal const val MAX_VISITS_PER_ACCOUNT = 2

/** The covers of friends on other instances for one account at the same time. The service holds each one completely. */
internal const val MAX_COVERS_PER_ACCOUNT = 6

/** One pool for each key. A pool disappears with its last user. */
private class Pools<Pool : Any>(private val create: () -> Pool) {
    private class Entry<Pool>(val pool: Pool) {
        var users = 0
    }

    private val entries = mutableMapOf<String, Entry<Pool>>()

    suspend fun <T> use(key: String, action: suspend (Pool) -> T): T {
        val entry = synchronized(entries) { entries.getOrPut(key) { Entry(create()) }.also { it.users++ } }
        try {
            return action(entry.pool)
        } finally {
            synchronized(entries) { if (--entry.users == 0) entries -= key }
        }
    }
}

/**
 * The places of each key at the same time. A call waits for its place for at most [maxWait].
 *
 * @param onBusy fails after this time
 */
internal class Places(private val perKey: Int, private val maxWait: Duration, private val onBusy: () -> Nothing) {
    private val pools = Pools { Semaphore(perKey) }

    suspend fun <T> withPlaceOf(key: String, action: suspend () -> T): T = pools.use(key) { places ->
        var hasPlace = false
        try {
            withTimeoutOrNull(maxWait) {
                places.acquire()
                hasPlace = true
            }
            if (!hasPlace) onBusy()
            action()
        } finally {
            if (hasPlace) places.release()
        }
    }
}

/** One visit at a time takes its units. So two new visits never hold a part each and wait for the other one. */
internal class MemoryUnits(val total: Int) {
    private val free = Semaphore(total)
    private val queue = Mutex()

    /** [onTake] runs for each unit, so a time limit at any moment loses none. */
    suspend fun take(count: Int, onTake: () -> Unit) = queue.withLock {
        repeat(count) {
            free.acquire()
            onTake()
        }
    }

    fun giveBack() = free.release()

    val used: Int get() = total - free.availablePermits
}

/**
 * Limits the memory of all visits together. A visit waits for its memory for at most [maxWait].
 *
 * @param totalMib the memory for all visits
 * @param shareMib the memory for all visits of one owner. A slow or hostile owner can't stop the other ones.
 * @param onBusy fails after the time to wait
 */
internal class VisitMemory(
    totalMib: Int,
    shareMib: Int = totalMib,
    private val maxWait: Duration,
    private val onBusy: () -> Nothing,
) {
    private val all = MemoryUnits(totalMib)
    val usedMib: Int get() = all.used
    private val shares = Pools { MemoryUnits(shareMib.coerceAtMost(totalMib)) }

    /** Reserves [startBytes] until the end of [use]. */
    suspend fun <T> reserve(owner: String, startBytes: Long = START_BYTES, use: suspend (Reservation) -> T): T =
        shares.use(owner) { share ->
            // The share is first. So a visit that waits for it holds no memory of the others.
            val reservation = Reservation(listOf(share, all))
            try {
                reservation.resizeTo(startBytes)
                use(reservation)
            } finally {
                reservation.shrinkTo(0)
            }
        }

    inner class Reservation internal constructor(private val pools: List<MemoryUnits>) {
        private val held = IntArray(pools.size)

        /** Reserves more memory, or gives a part back. A room that is larger than a complete pool gets all of it. */
        suspend fun resizeTo(bytes: Long) {
            val needed = ((bytes + UNIT_BYTES - 1) / UNIT_BYTES).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
            var isDone = false
            withTimeoutOrNull(maxWait) {
                pools.forEachIndexed { index, pool ->
                    val missing = needed.coerceAtMost(pool.total) - held[index]
                    if (missing > 0) pool.take(missing) { held[index]++ }
                }
                isDone = true
            }
            if (!isDone) onBusy()
            shrinkTo(needed)
        }

        internal fun shrinkTo(units: Int) = pools.forEachIndexed { index, pool ->
            while (held[index] > units) {
                pool.giveBack()
                held[index]--
            }
        }
    }
}
