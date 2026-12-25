package io.github.mr3zee.artlibrary.library.sharing

import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.CustomStatusTable
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.ExperienceTable
import io.github.mr3zee.artlibrary.library.ShelfTable
import io.github.mr3zee.artlibrary.library.collection.AccountWings
import io.github.mr3zee.artlibrary.library.collection.CustomStatus
import io.github.mr3zee.artlibrary.library.collection.WingState
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.security.MessageDigest
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.BinaryColumnType
import org.jetbrains.exposed.v1.core.Column
import org.jetbrains.exposed.v1.core.CustomFunction
import org.jetbrains.exposed.v1.core.CustomLongFunction
import org.jetbrains.exposed.v1.core.Expression
import org.jetbrains.exposed.v1.core.Join
import org.jetbrains.exposed.v1.core.JoinType
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.compoundOr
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
 * The wings that friends see: only the ones for which the owner answered "yes" to "Can your friends see this room?" (P-146). A wing without an
 * answer, a closed one, and one that the owner never opened are all absent, so nothing tells a friend which of them it is.
 */
internal fun wingsForFriends(wings: AccountWings): List<WingState> = wings.all().filter { it.isShared == true }

/**
 * The items that a friend can see in one of the [wingsForFriends]. The switches of the owner can only make this smaller. Each query for friends must
 * start with this condition.
 *
 * - An item of another wing is absent, so a visit to the books never shows a film.
 * - A hidden item is absent (P-044).
 * - An item in the crate is out of the library (P-116). It has no shelf, so without its condition it looks like an item on the cart.
 *
 * Crossed-out lines and crossed-out private notes need no condition here. They are in their own table, which this package never uses (P-125), so for a
 * friend a crossed-out line is a deleted one. `SharingServiceTest` checks the package.
 *
 * Both are the same condition of the same query. So a friend gets one answer for a hidden, a crated, a deleted, and an unknown item, after the
 * same work (P-046).
 */
internal fun itemsForFriends(accountId: Uuid, wing: Wing): Op<Boolean> =
    (ItemTable.accountId eq accountId) and (ItemTable.wing eq wing) and (ItemTable.hidden eq false) and (ItemTable.crated eq false)

/**
 * The experiences of the [itemsForFriends] that a friend can see: a read, and a watch or a play of the complete work. Each query for experiences must have
 * this condition too, also a count.
 *
 * Until step M6 of `docs/media-model.md`, friends get nothing else that is new with films, series, and games:
 * - A line of a season is absent. Without the season beside it, it looks like a line of the complete series.
 * - The venue, the extent, the minutes, and the total of a game are columns that no query of this package selects.
 * - The episodes, the ratings and the reviews of the seasons, the copies, and the notes are in tables that this package never uses.
 * - The edition of a game, the position face-out, and the parts of the cover are columns that no query of this package selects.
 */
internal val experiencesForFriends: Op<Boolean> = ExperienceTable.season.isNull()

/**
 * The filter for the friends of an account who visit one of its [wingsForFriends], inside a transaction. It selects only the rows and the columns that a friend can
 * see, so hidden data never leaves the database. One exception: [outline] selects all custom statuses and keeps the used
 * ones.
 *
 * The limits count only visible data. Otherwise the error tells a friend that hidden books exist.
 */
internal class VisibleItems(private val accountId: Uuid, private val wing: Wing, private val switches: SharingSwitches) {
    private val isVisible: Op<Boolean> =
        if (switches.showWishlist) itemsForFriends(accountId, wing) else itemsForFriends(accountId, wing) and ItemTable.shelfId.isNotNull()
    private val opinionReviewHash = hashOf(ItemTable.opinionReview).takeIf { switches.showReviews }
    private val opinionReviewBytes = CustomLongFunction("octet_length", ItemTable.opinionReview).takeIf { switches.showReviews }
    /** With the size of the review and not the review: the answer can have no place for it. */
    private val itemColumns = ITEM_COLUMNS + listOfNotNull(opinionReviewBytes)
    private val itemsOnShelves = ItemTable.join(ShelfTable, JoinType.INNER, ItemTable.shelfId, ShelfTable.id)

    fun record(itemId: Uuid): Uuid? = ItemTable.select(ItemTable.recordId)
        .where { isVisible and (ItemTable.id eq itemId) }
        .singleOrNull()?.get(ItemTable.recordId)

    // The outline.

    /** Holds about 33 bytes for each item, also when the library has many long reviews. */
    fun outline(ownerDisplayName: String): SharedOutline {
        val shelves = ShelfTable.select(ShelfTable.id, ShelfTable.name)
            .where { ShelfTable.isIn(accountId, wing) }
            .orderBy(ShelfTable.position)
            .limit(SharedLibraryLimits.MAX_SHELVES + 1)
            .map { it[ShelfTable.id] to it[ShelfTable.name] }
        if (shelves.size > SharedLibraryLimits.MAX_SHELVES) tooLarge()

        val entries = Entries()
        val columns = ITEM_COLUMNS + visibleColumns(ItemTable.opinionRatingQuarters) + listOfNotNull(opinionReviewHash)
        val onShelves = itemsOnShelves.select(columns).where { isVisible }
            .orderBy(ShelfTable.position to SortOrder.ASC, ItemTable.position to SortOrder.ASC)
        entries.add(onShelves)
        if (switches.showWishlist) entries.add(cart(columns))

        val statuses = customStatuses().filter { it.id in entries.statuses }
        val numbers = statuses.withIndex().associate { (index, status) -> status.id to index + 1 }
        val numbersOfItems = ByteArray(entries.count)
        entries.statusOfItem.forEach { (item, status) -> numbersOfItems[item] = numbers.getValue(status).toByte() }
        return SharedOutline(
            ownerDisplayName = ownerDisplayName,
            shelves = shelves.map { (id, name) -> SharedShelf(id, name, entries.countOfShelf[id] ?: 0) },
            cartItemCount = if (switches.showWishlist) entries.countOfShelf[null] ?: 0 else null,
            customStatuses = statuses,
            recordIds = entries.records.toByteArray(),
            customStatusNumbers = numbersOfItems,
            itemHashes = entries.hashes.toByteArray(),
        )
    }

    private inner class Entries {
        val records = ByteArrayOutputStream()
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
                records.write(row[ItemTable.recordId].toByteArray())
                hashes.write(row.hash(reads[row[ItemTable.id]]))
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
        val review = hashOf(ExperienceTable.review).takeIf { switches.showReviews }
        val hashes = HashMap<Uuid, ByteArray>()
        var item: Uuid? = null
        var count = 0
        var hash = Hash()
        fun finish() {
            item?.let { hashes[it] = hash.finish() }
            hash = Hash()
            count = 0
        }
        ExperienceTable.select(listOf(ExperienceTable.itemId) + visibleColumns(ExperienceTable.date, ExperienceTable.ratingQuarters) + listOfNotNull(review))
            .where { experiencesForFriends and (ExperienceTable.itemId inList items) }
            .orderBy(ExperienceTable.itemId to SortOrder.ASC, *ExperienceTable.newestFirst)
            .fetchSize(FETCHED_ITEMS)
            .forEach { row ->
                if (row[ExperienceTable.itemId] != item) {
                    finish()
                    item = row[ExperienceTable.itemId]
                }
                if (++count > SharedLibraryLimits.MAX_READS_OF_ITEM) tooLarge()
                hash.add(row.getOrNull(ExperienceTable.date))
                hash.add(row.getOrNull(ExperienceTable.ratingQuarters)?.toString())
                hash.add(review?.let { row.getOrNull(it) })
            }
        finish()
        return hashes
    }

    private fun hashOf(text: Column<String?>): CustomFunction<ByteArray?> {
        val utf8 = CustomFunction("convert_to", BinaryColumnType(HASH_BYTES), text, stringLiteral("UTF8"))
        return CustomFunction("sha256", BinaryColumnType(HASH_BYTES), utf8)
    }

    /** The columns that no switch hides. */
    private fun visibleColumns(vararg columns: Column<*>): List<Column<*>> = columns.filter {
        when (it) {
            ExperienceTable.date -> switches.showDates
            ExperienceTable.ratingQuarters, ItemTable.opinionRatingQuarters -> switches.showRatings
            ExperienceTable.review, ItemTable.opinionReview -> switches.showReviews
            else -> true
        }
    }

    /** An opinion without a visible value gives the hash of an item without an opinion. */
    private fun ResultRow.hash(reads: ByteArray?): ByteArray = Hash().apply {
        add(this@hash[ItemTable.id].toByteArray())
        add(toStatus().toString())
        add(this@hash[ItemTable.format]?.name)
        add(getOrNull(ItemTable.opinionRatingQuarters)?.toString())
        add(opinionReviewHash?.let { getOrNull(it) })
        add(reads)
    }.finish()

    private fun customStatuses(): List<CustomStatus> = CustomStatusTable
        .select(CustomStatusTable.id, CustomStatusTable.name, CustomStatusTable.color)
        .where { CustomStatusTable.isIn(accountId, wing) }
        .orderBy(CustomStatusTable.sequence)
        .map { CustomStatus(it[CustomStatusTable.id], it[CustomStatusTable.name], it[CustomStatusTable.color]) }

    // The items.

    /**
     * Returns the next items, or `null` when the account doesn't show [after]. The items have all their reads, except for one item that is
     * too large for one answer. An item always has its complete opinion, which is much smaller than an answer.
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
        val complete = rows.takeWhile { row ->
            val reads = sizes[row[ItemTable.id]]
            budget.take(reads?.count ?: 0, (reads?.bytes ?: 0) + row.opinionBytes())
        }
        if (complete.isEmpty() && continued.isEmpty() && rows.isNotEmpty()) {
            val row = rows.first()
            val first = Budget().apply { take(0, row.opinionBytes()) }
            val opinions = opinionsOf(listOf(row[ItemTable.id]))
            val reads = readsOf(row[ItemTable.id], skip = 0, first)
            return SharedItems(emptyList(), listOf(row.toItem(reads, opinions)), hasMoreReads = first.isFull)
        }
        val ids = complete.map { it[ItemTable.id] }
        val reads = readsOf(ids)
        val opinions = opinionsOf(ids)
        return SharedItems(continued, complete.map { it.toItem(reads[it[ItemTable.id]].orEmpty(), opinions) }, hasMoreReads = false)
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
        return onShelves + cart(itemColumns, isNext).limit(left)
    }

    private fun onShelves(isNext: Op<Boolean>): List<ResultRow> = itemsOnShelves.select(itemColumns)
        .where { isVisible and ShelfTable.isIn(accountId, wing) and isNext }
        .orderBy(ShelfTable.position to SortOrder.ASC, ItemTable.position to SortOrder.ASC)
        .limit(SharedItemsLimits.ITEMS)
        .toList()

    private fun cart(columns: List<Expression<*>>, isNext: Op<Boolean> = Op.TRUE): Query = ItemTable.select(columns)
        .where { isVisible and ItemTable.shelfId.isNull() and isNext }
        .orderBy(ItemTable.position)

    private fun sizesOfReads(items: List<Uuid>): Map<Uuid, Size> {
        val count = ExperienceTable.id.count()
        val bytes = CustomLongFunction("octet_length", ExperienceTable.review).sum().takeIf { switches.showReviews }
        return ExperienceTable.select(listOfNotNull(ExperienceTable.itemId, count, bytes))
            .where { experiencesForFriends and (ExperienceTable.itemId inList items) }
            .groupBy(ExperienceTable.itemId)
            .associate { row ->
                row[ExperienceTable.itemId] to Size(row[count].toInt(), row[count] * BYTES_OF_READ + (bytes?.let { row[it] } ?: 0))
            }
    }

    private fun ResultRow.opinionBytes(): Long = opinionReviewBytes?.let { getOrNull(it) } ?: 0

    /** The visible opinions by the item. An opinion without a visible value is absent. */
    private fun opinionsOf(items: List<Uuid>): Map<Uuid, SharedOpinion> {
        val columns = visibleColumns(ItemTable.opinionRatingQuarters, ItemTable.opinionReview)
        if (columns.isEmpty()) return emptyMap()
        return ItemTable.select(columns + ItemTable.id)
            .where { (ItemTable.id inList items) and columns.map { it.isNotNull() }.compoundOr() }
            .associate { row ->
                row[ItemTable.id] to SharedOpinion(
                    ratingQuarters = row.getOrNull(ItemTable.opinionRatingQuarters)?.toInt(),
                    review = row.getOrNull(ItemTable.opinionReview),
                )
            }
    }

    /** The reads of small items. The date gives the order also when a friend doesn't see it. */
    private fun readsOf(items: List<Uuid>): Map<Uuid, List<SharedRead>> = reads().where { experiencesForFriends and (ExperienceTable.itemId inList items) }
        .groupBy({ it[ExperienceTable.itemId] }) { it.toRead() }

    /** The next reads of one item, until the [budget] is full. The first one always has a place. */
    private fun readsOf(item: Uuid, skip: Int, budget: Budget): List<SharedRead> = buildList {
        val rows = reads().where { experiencesForFriends and (ExperienceTable.itemId eq item) }.offset(skip.toLong()).fetchSize(FETCHED_REVIEWS)
        for (row in rows) {
            val read = row.toRead()
            if (!budget.take(1, BYTES_OF_READ + (read.review?.encodeToByteArray()?.size ?: 0).toLong())) break
            add(read)
        }
    }

    private fun reads(): Query = ExperienceTable
        .select(visibleColumns(ExperienceTable.itemId, ExperienceTable.date, ExperienceTable.ratingQuarters, ExperienceTable.review))
        .orderBy(*ExperienceTable.newestFirst)

    private fun ResultRow.toRead() = SharedRead(
        date = getOrNull(ExperienceTable.date),
        ratingQuarters = getOrNull(ExperienceTable.ratingQuarters)?.toInt(),
        review = getOrNull(ExperienceTable.review),
    )

    private fun ResultRow.toItem(reads: List<SharedRead>, opinions: Map<Uuid, SharedOpinion>) = SharedItem(
        id = this[ItemTable.id],
        recordId = this[ItemTable.recordId],
        status = toStatus(),
        format = this[ItemTable.format],
        reads = reads,
        opinion = opinions[this[ItemTable.id]],
    )

    private fun ResultRow.toStatus(): ItemStatus? = this[ItemTable.builtInStatus]?.let(ItemStatus::BuiltIn)
        ?: this[ItemTable.customStatusId]?.let { ItemStatus.Custom(it.toString()) }

    private companion object {
        val ITEM_COLUMNS = listOf(
            ItemTable.id,
            ItemTable.recordId,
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

internal fun experiencesWithItems(): Join = ExperienceTable.join(ItemTable, JoinType.INNER, ExperienceTable.itemId, ItemTable.id)
