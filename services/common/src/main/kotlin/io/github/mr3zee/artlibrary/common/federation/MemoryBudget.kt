package io.github.mr3zee.artlibrary.common.federation

/** A limit for the memory of all calls together, in bytes. */
class MemoryBudget(private val total: Long) {
    private var used = 0L

    init {
        require(total > 0) { "The budget has $total bytes." }
    }

    /** Returns `false` when the budget has less than [bytes]. Each reserved byte needs one [release]. */
    @Synchronized
    fun tryReserve(bytes: Long): Boolean {
        require(bytes >= 0) { "A negative number of bytes: $bytes." }
        if (bytes > total - used) return false
        used += bytes
        return true
    }

    @Synchronized
    fun release(bytes: Long) {
        check(bytes in 0..used) { "The budget has $used bytes in use, not $bytes." }
        used -= bytes
    }

    @get:Synchronized
    val free: Long get() = total - used
}
