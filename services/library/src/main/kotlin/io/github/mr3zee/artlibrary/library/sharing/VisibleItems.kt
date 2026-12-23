package io.github.mr3zee.artlibrary.library.sharing

import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.library.CustomStatusTable
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.ReadTable
import io.github.mr3zee.artlibrary.library.ShelfTable
import io.github.mr3zee.artlibrary.library.collection.CustomStatus
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.security.MessageDigest
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.BinaryColumnType
import org.jetbrains.exposed.v1.core.Column
import org.jetbrains.exposed.v1.core.CustomFunction
import org.jetbrains.exposed.v1.core.CustomLongFunction
import org.jetbrains.exposed.v1.core.Join
import org.jetbrains.exposed.v1.core.JoinType
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.count
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.isNotNull
import org.jetbrains.exposed.v1.core.isNull
import org.jetbrains.exposed.v1.core.or
import org.jetbrains.exposed.v1.core.stringLiteral
import org.jetbrains.exposed.v1.core.sum
import org.jetbrains.exposed.v1.jdbc.Query
import org.jetbrains.exposed.v1.jdbc.select

/** The largest library that a friend can visit. The numbers are the ones of `artlibrary.federation.v1`. They only stop a broken library. */
internal object SharedLibraryLimits {
    const val MAX_SHELVES = 2_000
    const val MAX_ITEMS = 200_000
    const val MAX_READS_OF_ITEM = 1_000
}

/** The limits of one answer with items. */
internal object SharedItemsLimits {
    const val ITEMS = 500
    const val READS = 2_500

    /** The reads with their texts. */
    const val BYTES = 384 * 1024
}

/**
 * The filter for the friends of an account, inside a transaction. It selects only the rows and the columns that a friend can
 * see, so hidden data never leaves the database. One exception: [outline] selects all custom statuses and keeps the used
 * ones.
 *
 * The limits count only visible data. Otherwise the error tells a friend that hidden books exist.
 */
internal class VisibleItems(private val accountId: Uuid, private val switches: SharingSwitches) {
    private val isVisible: Op<Boolean> = run {
        val isShown = (ItemTable.accountId eq accountId) and (ItemTable.hidden eq false)
        if (switches.showWishlist) isShown else isShown and ItemTable.shelfId.isNotNull()
    }
    private val itemsOnShelves = ItemTable.join(ShelfTable, JoinType.INNER, ItemTable.shelfId, ShelfTable.id)

    fun edition(itemId: Uuid): Uuid? = ItemTable.select(ItemTable.editionId)
        .where { isVisible and (ItemTable.id eq itemId) }
        .singleOrNull()?.get(ItemTable.editionId)

    // The outline.

    /** Holds about 33 bytes for each item, also when the library has many long reviews. */
    fun outline(ownerDisplayName: String): SharedOutline {
        val shelves = ShelfTable.select(ShelfTable.id, ShelfTable.name)
            .where { ShelfTable.accountId eq accountId }
            .orderBy(ShelfTable.position)
            .limit(SharedLibraryLimits.MAX_SHELVES + 1)
            .map { it[ShelfTable.id] to it[ShelfTable.name] }
        if (shelves.size > SharedLibraryLimits.MAX_SHELVES) tooLarge()

        val entries = Entries()
        val onShelves = itemsOnShelves.select(ITEM_COLUMNS).where { isVisible }
            .orderBy(ShelfTable.position to SortOrder.ASC, ItemTable.position to SortOrder.ASC)
        entries.add(onShelves)
        if (switches.showWishlist) entries.add(cart())

        val statuses = customStatuses().filter { it.id in entries.statuses }
        val numbers = statuses.withIndex().associate { (index, status) -> status.id to index + 1 }
        val numbersOfItems = ByteArray(entries.count)
        entries.statusOfItem.forEach { (item, status) -> numbersOfItems[item] = numbers.getValue(status).toByte() }
        return SharedOutline(
            ownerDisplayName = ownerDisplayName,
            shelves = shelves.map { (id, name) -> SharedShelf(id, name, entries.countOfShelf[id] ?: 0) },
            cartItemCount = if (switches.showWishlist) entries.countOfShelf[null] ?: 0 else null,
            customStatuses = statuses,
            editionIds = entries.editions.toByteArray(),
            customStatusNumbers = numbersOfItems,
            itemHashes = entries.hashes.toByteArray(),
        )
    }

    private inner class Entries {
        val editions = ByteArrayOutputStream()
        val hashes = ByteArrayOutputStream()
        val countOfShelf = HashMap<Uuid?, Int>()

        /** By the index of the item. Most items have a built-in status. */
        val statusOfItem = HashMap<Int, Uuid>()
        val statuses = HashSet<Uuid>()
        var count = 0
            private set

        fun add(items: Query) = items.fetchSize(FETCHED_ITEMS).asSequence().chunked(FETCHED_ITEMS).forEach { rows ->
            val reads = hashesOfReads(rows.map { it[ItemTable.id] })
            for (row in rows) {
                if (count == SharedLibraryLimits.MAX_ITEMS) tooLarge()
                editions.write(row[ItemTable.editionId].toByteArray())
                hashes.write(row.toItem(emptyList()).hash(reads[row[ItemTable.id]]))
                countOfShelf.merge(row[ItemTable.shelfId], 1, Int::plus)
                row[ItemTable.customStatusId]?.let { status ->
                    statusOfItem[count] = statuses.find { it == status } ?: status.also(statuses::add)
                }
                count++
            }
        }
    }

    /** The database makes the hash of each review, so the reviews of a large library never leave it here. */
    private fun hashesOfReads(items: List<Uuid>): Map<Uuid, ByteArray> {
        val review = CustomFunction("sha256", BinaryColumnType(HASH_BYTES), utf8(ReadTable.review)).takeIf { switches.showReviews }
        val hashes = HashMap<Uuid, ByteArray>()
        var item: Uuid? = null
        var count = 0
        var hash = Hash()
        fun finish() {
            item?.let { hashes[it] = hash.finish() }
            hash = Hash()
            count = 0
        }
        ReadTable.select(listOf(ReadTable.itemId) + visibleColumns(ReadTable.date, ReadTable.ratingQuarters) + listOfNotNull(review))
            .where { ReadTable.itemId inList items }
            .orderBy(ReadTable.itemId to SortOrder.ASC, ReadTable.date to SortOrder.DESC, ReadTable.sequence to SortOrder.DESC)
            .fetchSize(FETCHED_ITEMS)
            .forEach { row ->
                if (row[ReadTable.itemId] != item) {
                    finish()
                    item = row[ReadTable.itemId]
                }
                if (++count > SharedLibraryLimits.MAX_READS_OF_ITEM) tooLarge()
                hash.add(row.getOrNull(ReadTable.date))
                hash.add(row.getOrNull(ReadTable.ratingQuarters)?.toString())
                hash.add(review?.let { row.getOrNull(it) })
            }
        finish()
        return hashes
    }

    private fun utf8(text: Column<String?>) = CustomFunction("convert_to", BinaryColumnType(HASH_BYTES), text, stringLiteral("UTF8"))

    /** The columns that no switch hides. */
    private fun visibleColumns(vararg columns: Column<*>): List<Column<*>> = columns.filter {
        when (it) {
            ReadTable.date -> switches.showDates
            ReadTable.ratingQuarters -> switches.showRatings
            ReadTable.review -> switches.showReviews
            else -> true
        }
    }

    private fun SharedItem.hash(reads: ByteArray?): ByteArray = Hash().apply {
        add(id.toByteArray())
        add(status.toString())
        add(format?.name)
        add(reads)
    }.finish()

    private fun customStatuses(): List<CustomStatus> = CustomStatusTable
        .select(CustomStatusTable.id, CustomStatusTable.name, CustomStatusTable.color)
        .where { CustomStatusTable.accountId eq accountId }
        .orderBy(CustomStatusTable.sequence)
        .map { CustomStatus(it[CustomStatusTable.id], it[CustomStatusTable.name], it[CustomStatusTable.color]) }

    // The items.

    /**
     * Returns the next items, or `null` when the account doesn't show [after]. The items have all their reads, except for one item that is
     * too large for one answer.
     *
     * @param after the last item that the caller has, or `null` for the start
     * @param readsOfItem the number of reads of [after] that the caller has, or `null` for all
     */
    fun items(after: Uuid?, readsOfItem: Int?): SharedItems? {
        val start = after?.let { position(it) ?: return null }
        val budget = Budget()
        val continued = if (after != null && readsOfItem != null) readsOf(after, readsOfItem, budget) else emptyList()
        if (budget.isFull) return SharedItems(continued, emptyList(), hasMoreReads = true)

        val rows = itemsAfter(start)
        val sizes = sizesOfReads(rows.map { it[ItemTable.id] })
        val complete = rows.takeWhile { row -> sizes[row[ItemTable.id]]?.let { budget.take(it.count, it.bytes) } ?: true }
        if (complete.isEmpty() && continued.isEmpty() && rows.isNotEmpty()) {
            val row = rows.first()
            val first = Budget()
            val reads = readsOf(row[ItemTable.id], skip = 0, first)
            return SharedItems(emptyList(), listOf(row.toItem(reads)), hasMoreReads = first.isFull)
        }
        val reads = readsOf(complete.map { it[ItemTable.id] })
        return SharedItems(continued, complete.map { it.toItem(reads[it[ItemTable.id]].orEmpty()) }, hasMoreReads = false)
    }

    private class Size(val count: Int, val bytes: Long)

    /** Stops at the first part without a place. */
    private class Budget {
        private var count = 0
        private var bytes = 0L
        var isFull = false
            private set

        fun take(count: Int, bytes: Long): Boolean {
            if (this.count + count > SharedItemsLimits.READS || this.bytes + bytes > SharedItemsLimits.BYTES) isFull = true
            if (isFull) return false
            this.count += count
            this.bytes += bytes
            return true
        }
    }

    /** @property shelf the position of the shelf, or `null` for the cart */
    private class Position(val shelf: Int?, val item: Int)

    private fun position(itemId: Uuid): Position? = ItemTable
        .join(ShelfTable, JoinType.LEFT, ItemTable.shelfId, ShelfTable.id)
        .select(ItemTable.shelfId, ItemTable.position, ShelfTable.position)
        .where { isVisible and (ItemTable.id eq itemId) }
        .singleOrNull()
        ?.let { row -> Position(row[ItemTable.shelfId]?.let { row[ShelfTable.position] }, row[ItemTable.position]) }

    private fun itemsAfter(start: Position?): List<ResultRow> {
        val shelf = start?.shelf
        val onShelves = when {
            start == null -> onShelves(Op.TRUE)
            shelf == null -> emptyList()
            else -> onShelves(
                (ShelfTable.position greater shelf) or ((ShelfTable.position eq shelf) and (ItemTable.position greater start.item)),
            )
        }
        val left = SharedItemsLimits.ITEMS - onShelves.size
        if (left == 0 || !switches.showWishlist) return onShelves
        val isNext = if (start != null && shelf == null) ItemTable.position greater start.item else Op.TRUE
        return onShelves + cart(isNext).limit(left)
    }

    private fun onShelves(isNext: Op<Boolean>): List<ResultRow> = itemsOnShelves.select(ITEM_COLUMNS)
        .where { isVisible and (ShelfTable.accountId eq accountId) and isNext }
        .orderBy(ShelfTable.position to SortOrder.ASC, ItemTable.position to SortOrder.ASC)
        .limit(SharedItemsLimits.ITEMS)
        .toList()

    private fun cart(isNext: Op<Boolean> = Op.TRUE): Query = ItemTable.select(ITEM_COLUMNS)
        .where { isVisible and ItemTable.shelfId.isNull() and isNext }
        .orderBy(ItemTable.position)

    private fun sizesOfReads(items: List<Uuid>): Map<Uuid, Size> {
        val count = ReadTable.id.count()
        val bytes = CustomLongFunction("octet_length", ReadTable.review).sum().takeIf { switches.showReviews }
        return ReadTable.select(listOfNotNull(ReadTable.itemId, count, bytes))
            .where { ReadTable.itemId inList items }
            .groupBy(ReadTable.itemId)
            .associate { row ->
                row[ReadTable.itemId] to Size(row[count].toInt(), row[count] * BYTES_OF_READ + (bytes?.let { row[it] } ?: 0))
            }
    }

    /** The reads of small items. The date gives the order also when a friend doesn't see it. */
    private fun readsOf(items: List<Uuid>): Map<Uuid, List<SharedRead>> = reads().where { ReadTable.itemId inList items }
        .groupBy({ it[ReadTable.itemId] }) { it.toRead() }

    /** The next reads of one item, until the [budget] is full. The first one always has a place. */
    private fun readsOf(item: Uuid, skip: Int, budget: Budget): List<SharedRead> = buildList {
        val rows = reads().where { ReadTable.itemId eq item }.offset(skip.toLong()).fetchSize(FETCHED_REVIEWS)
        for (row in rows) {
            val read = row.toRead()
            if (!budget.take(1, BYTES_OF_READ + (read.review?.encodeToByteArray()?.size ?: 0).toLong())) break
            add(read)
        }
    }

    private fun reads(): Query = ReadTable
        .select(visibleColumns(ReadTable.itemId, ReadTable.date, ReadTable.ratingQuarters, ReadTable.review))
        .orderBy(ReadTable.date to SortOrder.DESC, ReadTable.sequence to SortOrder.DESC)

    private fun ResultRow.toRead() = SharedRead(
        date = getOrNull(ReadTable.date),
        ratingQuarters = getOrNull(ReadTable.ratingQuarters)?.toInt(),
        review = getOrNull(ReadTable.review),
    )

    private fun ResultRow.toItem(reads: List<SharedRead>) = SharedItem(
        id = this[ItemTable.id],
        editionId = this[ItemTable.editionId],
        status = this[ItemTable.builtInStatus]?.let(ItemStatus::BuiltIn)
            ?: this[ItemTable.customStatusId]?.let { ItemStatus.Custom(it.toString()) },
        format = this[ItemTable.format],
        reads = reads,
    )

    private companion object {
        val ITEM_COLUMNS = listOf(
            ItemTable.id,
            ItemTable.editionId,
            ItemTable.shelfId,
            ItemTable.builtInStatus,
            ItemTable.customStatusId,
            ItemTable.format,
        )
        const val HASH_BYTES = 32
        const val FETCHED_ITEMS = 1_000
        const val FETCHED_REVIEWS = 20

        /** More than a read without its review needs. */
        const val BYTES_OF_READ = 32L
    }
}

/** A SHA-256 hash over values. An absent value is different from an empty one, and the length of each value counts. */
private class Hash {
    private val digest = MessageDigest.getInstance("SHA-256")

    fun add(value: ByteArray?) {
        digest.update(ByteBuffer.allocate(Int.SIZE_BYTES).putInt(value?.size ?: -1).array())
        value?.let(digest::update)
    }

    fun add(value: String?) = add(value?.encodeToByteArray())

    fun finish(): ByteArray = digest.digest().copyOf(ENTRY_BYTES)

    private companion object {
        const val ENTRY_BYTES = 16
    }
}

internal fun readsWithItems(): Join = ReadTable.join(ItemTable, JoinType.INNER, ReadTable.itemId, ItemTable.id)
