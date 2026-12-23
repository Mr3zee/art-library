package io.github.mr3zee.artlibrary.common.federation

/**
 * Returns the memory for all answers of one direction: 256 MiB, but not more than an eighth of the heap. Together with the visits of the own users,
 * both directions then fit into the heap of a small container, also when several other instances are hostile.
 */
fun answerMemory(heapBytes: Long = Runtime.getRuntime().maxMemory()): Long = minOf(256L * 1024 * 1024, heapBytes / 8)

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
