package io.github.mr3zee.artlibrary.common.federation

/**
 * A limit for the memory of all calls together, in bytes.
 *
 * @param share the limit for one owner, so a hostile instance can't use all memory
 */
class MemoryBudget(private val total: Long, private val share: Long = total) {
    private var used = 0L
    private val usedByOwner = HashMap<String, Long>()

    init {
        require(total > 0) { "The budget has $total bytes." }
    }

    /** Returns `false` when the budget or the share of [owner] has less than [bytes]. Each reserved byte needs one [release]. */
    @Synchronized
    fun tryReserve(bytes: Long, owner: String = ""): Boolean {
        require(bytes >= 0) { "A negative number of bytes: $bytes." }
        val ofOwner = usedByOwner[owner] ?: 0
        if (bytes > total - used || bytes > share - ofOwner) return false
        used += bytes
        if (bytes > 0) usedByOwner[owner] = ofOwner + bytes
        return true
    }

    @Synchronized
    fun release(bytes: Long, owner: String = "") {
        val ofOwner = usedByOwner[owner] ?: 0
        check(bytes in 0..ofOwner) { "The owner has $ofOwner bytes in use, not $bytes." }
        if (bytes == ofOwner) usedByOwner -= owner else usedByOwner[owner] = ofOwner - bytes
        used -= bytes
    }

    @get:Synchronized
    val free: Long get() = total - used
}
