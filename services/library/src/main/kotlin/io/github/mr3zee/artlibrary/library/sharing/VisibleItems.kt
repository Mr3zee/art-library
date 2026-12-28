package io.github.mr3zee.artlibrary.library.sharing

import io.github.mr3zee.artlibrary.domain.Holding
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.CustomStatusTable
import io.github.mr3zee.artlibrary.library.ExperienceTable
import io.github.mr3zee.artlibrary.library.HoldingTable
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.SeasonProgressTable
import io.github.mr3zee.artlibrary.library.ShelfTable
import io.github.mr3zee.artlibrary.library.collection.AccountWings
import io.github.mr3zee.artlibrary.library.collection.CustomStatus
import io.github.mr3zee.artlibrary.library.collection.WingState
import io.github.mr3zee.artlibrary.library.toCrop
import java.io.ByteArrayOutputStream
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.Column
import org.jetbrains.exposed.v1.core.CustomFunction
import org.jetbrains.exposed.v1.core.CustomLongFunction
import org.jetbrains.exposed.v1.core.Expression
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
import org.jetbrains.exposed.v1.core.sum
import org.jetbrains.exposed.v1.jdbc.Query
import org.jetbrains.exposed.v1.jdbc.select

/** The largest library that a friend can visit. The numbers are the ones of `artlibrary.federation.v1`. They only stop a broken library. */
internal object SharedLibraryLimits {
    const val MAX_SHELVES = 2_000
    const val MAX_ITEMS = 200_000
    const val MAX_READS_OF_ITEM = 1_000
    const val MAX_SEASONS_OF_ITEM = 1_000

    /** The reviews of the unfinished seasons of one item: 13 of the longest ones in Cyrillic letters. */
    const val MAX_SEASON_BYTES_OF_ITEM = 256 * 1024
}

/** The limits of one answer with items. */
internal object SharedItemsLimits {
    const val ITEMS = 500
    const val READS = 2_500

    /** The reads with their texts. */
    const val BYTES = 384 * 1024
}

/**
 * The wings that friends see, in the order of the rooms: each opened wing that the owner didn't close for friends (P-163). A closed wing, one that the
 * owner never opened, and one that the instance doesn't have are all absent, so nothing tells a friend which of them it is, or how many there are.
 *
 * @param isReviewed the owner confirmed the card "What friends see". Until then, friends see no wing.
 */
internal fun wingsForFriends(wings: AccountWings, isReviewed: Boolean): List<WingState> {
    if (!isReviewed) return emptyList()
    return wings.all().filter { it.isShared }
}

/**
 * The items that a friend can see in one of the [wingsForFriends]. The switches of the owner can only make this smaller. Each query for friends must
 * start with this condition.
 *
 * - An item of another wing is absent, so a visit to the books never shows a film.
 * - An item of a kind that the app of the friend doesn't know is absent. This isn't a secret: a newer app shows it.
 * - A hidden item is absent (P-044).
 * - An item in the crate is out of the library (P-116). It has no shelf, so without its condition it looks like an item on the cart.
 *
 * Crossed-out lines and crossed-out private notes need no condition here. They are in their own table, which this package never uses (P-125), so for a
 * friend a crossed-out line is a deleted one. `SharingServiceTest` checks the package.
 *
 * All are the same condition of the same query. So a friend gets one answer for a hidden, a crated, a deleted, and an unknown item, after the
 * same work (P-046).
 *
 * @param kindsOfReader the kinds that the app of the friend knows
 */
internal fun itemsForFriends(accountId: Uuid, wing: Wing, kindsOfReader: Set<ItemKind>): Op<Boolean> =
    (ItemTable.accountId eq accountId) and
        (ItemTable.wing eq wing) and
        (ItemTable.kind inList kindsOfReader) and
        (ItemTable.hidden eq false) and
        (ItemTable.crated eq false)

/**
 * The filter for the friends of an account who visit one of its [wingsForFriends], inside a transaction. It selects only the rows of [itemsForFriends] and
 * the columns of [VisibleFacts], so hidden data never leaves the database. One exception: [outline] selects all custom statuses and keeps the used
 * ones.
 *
 * The limits count only visible data. Otherwise the error tells a friend that hidden books exist.
 */
internal class VisibleItems(private val accountId: Uuid, private val wing: Wing, private val switches: SharingSwitches, kindsOfReader: Set<ItemKind>) {
    private val isVisible: Op<Boolean> = itemsForFriends(accountId, wing, kindsOfReader).let { items ->
        if (switches.showWishlist) items else items and ItemTable.shelfId.isNotNull()
    }
    private val facts = VisibleFacts(switches, wing)
    private val hashes = ItemHashes(facts)
    private val itemsOnShelves = ItemTable.join(ShelfTable, JoinType.INNER, ItemTable.shelfId, ShelfTable.id)

    fun record(itemId: Uuid): SharedRecord? = ItemTable.select(ItemTable.recordId, ItemTable.kind)
        .where { isVisible and (ItemTable.id eq itemId) }
        .singleOrNull()?.let { SharedRecord(it[ItemTable.recordId], it[ItemTable.kind]) }

    // The outline.

    /** Holds about 33 bytes for each item, also when the library has many long reviews. */
    fun outline(ownerDisplayName: String, sharedWings: List<Wing>): SharedOutline {
        val shelves = ShelfTable.select(ShelfTable.id, ShelfTable.name)
            .where { ShelfTable.isIn(accountId, wing) }
            .orderBy(ShelfTable.position)
            .limit(SharedLibraryLimits.MAX_SHELVES + 1)
            .map { it[ShelfTable.id] to it[ShelfTable.name] }
        if (shelves.size > SharedLibraryLimits.MAX_SHELVES) tooLarge()

        val entries = Entries()
        val columns = PLACE_COLUMNS + hashes.columns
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
            sharedWings = sharedWings,
            shelves = shelves.map { (id, name) -> SharedShelf(id, name, entries.countOfShelf[id] ?: 0) },
            cartItemCount = if (switches.showWishlist) entries.countOfShelf[null] ?: 0 else null,
            customStatuses = statuses,
            recordIds = entries.records.toByteArray(),
            customStatusNumbers = numbersOfItems,
            itemHashes = entries.itemHashes.toByteArray(),
            poses = entries.poses,
        )
    }

    private inner class Entries {
        val records = ByteArrayOutputStream()
        val itemHashes = ByteArrayOutputStream()
        val countOfShelf = HashMap<Uuid?, Int>()

        /** By the index of the item. Most items have a built-in status. */
        val statusOfItem = HashMap<Int, Uuid>()
        val statuses = HashSet<Uuid>()
        val poses = ArrayList<SharedPose>()
        private val visiblePoses = VisiblePoses()
        var count = 0
            private set

        fun add(items: Query) = items.fetchSize(FETCHED_ITEMS).asSequence().chunked(FETCHED_ITEMS).forEach { rows ->
            val ids = rows.map { it[ItemTable.id] }
            checkSeasons(ids)
            val lists = hashes.listsOf(ids)
            for (row in rows) {
                if (count == SharedLibraryLimits.MAX_ITEMS) tooLarge()
                records.write(row[ItemTable.recordId].toByteArray())
                itemHashes.write(hashes.of(row, lists))
                poses += visiblePoses.next(row)
                countOfShelf.merge(row[ItemTable.shelfId], 1, Int::plus)
                row[ItemTable.customStatusId]?.let { status ->
                    statusOfItem[count] = statuses.find { it == status } ?: status.also(statuses::add)
                }
                count++
            }
        }
    }

    /** The reviews of the seasons of one item always go into one message, so they have a limit. */
    private fun checkSeasons(items: List<Uuid>) {
        if (seasonSizesOf(items).values.any { it.bytes > SharedLibraryLimits.MAX_SEASON_BYTES_OF_ITEM }) tooLarge()
    }

    private fun customStatuses(): List<CustomStatus> = CustomStatusTable
        .select(CustomStatusTable.id, CustomStatusTable.name, CustomStatusTable.color)
        .where { CustomStatusTable.isIn(accountId, wing) }
        .orderBy(CustomStatusTable.sequence)
        .map { CustomStatus(it[CustomStatusTable.id], it[CustomStatusTable.name], it[CustomStatusTable.color]) }

    // The items.

    /**
     * Returns the next items, or `null` when the account doesn't show [after]. The items have all their reads, except for one item that is
     * too large for one answer. An item always has all its other facts, which are smaller than an answer.
     *
     * @param after the last item that the caller has, or `null` for the start
     * @param readsOfItem the number of reads of [after] that the caller has, or `null` for all
     */
    fun items(after: Uuid?, readsOfItem: Int?): SharedItems? {
        val start = after?.let { position(it) ?: return null }
        val budget = Budget()
        val continued = if (after != null && readsOfItem != null) readsOf(after, readsOfItem, budget) else emptyList()
        if (budget.isFull) return SharedItems(continued, emptyList(), hasMoreReads = true)

        val poses = VisiblePoses(start?.shelfId, start?.stackId)
        val rows = itemsAfter(start).map { Row(it, poses.next(it)) }
        val sizes = Sizes(rows)
        val complete = rows.takeWhile { budget.take(sizes.readsOf(it), sizes.bytesOf(it) + sizes.bytesOfReads(it)) }
        val first = rows.firstOrNull()
        if (complete.isEmpty() && continued.isEmpty() && first != null) {
            val rest = Budget().apply { take(0, sizes.bytesOf(first)) }
            val reads = readsOf(first.id, skip = 0, rest)
            return SharedItems(emptyList(), toItems(listOf(first), mapOf(first.id to reads)), hasMoreReads = rest.isFull)
        }
        return SharedItems(continued, toItems(complete, readsOf(complete.map { it.id })), hasMoreReads = false)
    }

    /** An item without the text of its opinion, because the answer can have no place for it. */
    private class Row(val columns: ResultRow, val pose: SharedPose) {
        val id: Uuid = columns[ItemTable.id]
    }

    private class Size(val count: Int, val bytes: Long)

    /** The sizes of the visible texts and lists. */
    private inner class Sizes(rows: List<Row>) {
        private val ids = rows.map { it.id }
        private val reads = sizesOf(ids, ExperienceTable.itemId, ExperienceTable.review, BYTES_OF_READ)
        private val seasons = seasonSizesOf(ids)
        private val copies = if (facts.ofCopy.isEmpty()) emptyMap() else sizesOf(ids, HoldingTable.itemId, text = null, BYTES_OF_COPY)

        fun readsOf(row: Row): Int = reads[row.id]?.count ?: 0
        fun bytesOfReads(row: Row): Long = reads[row.id]?.bytes ?: 0
        fun bytesOf(row: Row): Long =
            (row.columns.getOrNull(bytesOfOpinion) ?: 0) + (seasons[row.id]?.bytes ?: 0) + (copies[row.id]?.bytes ?: 0)
    }

    private fun seasonSizesOf(items: List<Uuid>): Map<Uuid, Size> = if (facts.ofSeason.isEmpty()) emptyMap() else {
        sizesOf(items, SeasonProgressTable.itemId, SeasonProgressTable.opinionReview, BYTES_OF_SEASON, facts.hasVisibleSeasonValue())
    }

    private fun sizesOf(
        items: List<Uuid>, itemId: Column<Uuid>, text: Column<String?>?, bytesOfRow: Long, condition: Op<Boolean> = Op.TRUE,
    ): Map<Uuid, Size> {
        val count = itemId.count()
        val bytes = text?.takeIf(facts::shows)?.let { bytesOf(it).sum() }
        return itemId.table.select(listOfNotNull(itemId, count, bytes))
            .where { condition and (itemId inList items) }
            .groupBy(itemId)
            .associate { row -> row[itemId] to Size(row[count].toInt(), row[count] * bytesOfRow + (bytes?.let { row[it] } ?: 0)) }
    }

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

    /**
     * @property shelf the position of the shelf, or `null` for the cart
     * @property shelfId and [stackId] give the pose of the next item
     */
    private class Position(val shelf: Int?, val item: Int, val shelfId: Uuid?, val stackId: Uuid?)

    private fun position(itemId: Uuid): Position? = ItemTable
        .join(ShelfTable, JoinType.LEFT, ItemTable.shelfId, ShelfTable.id)
        .select(ItemTable.shelfId, ItemTable.stackId, ItemTable.position, ShelfTable.position)
        .where { isVisible and (ItemTable.id eq itemId) }
        .singleOrNull()
        ?.let { row ->
            val shelfId = row[ItemTable.shelfId]
            Position(shelfId?.let { row[ShelfTable.position] }, row[ItemTable.position], shelfId, row[ItemTable.stackId])
        }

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

    private val bytesOfOpinion = bytesOf(ItemTable.opinionReview)
    private val itemColumns: List<Expression<*>> =
        PLACE_COLUMNS + (facts.ofItem - ItemTable.opinionReview) + listOfNotNull(bytesOfOpinion.takeIf { facts.shows(ItemTable.opinionReview) })

    private fun onShelves(isNext: Op<Boolean>): List<ResultRow> = itemsOnShelves.select(itemColumns)
        .where { isVisible and ShelfTable.isIn(accountId, wing) and isNext }
        .orderBy(ShelfTable.position to SortOrder.ASC, ItemTable.position to SortOrder.ASC)
        .limit(SharedItemsLimits.ITEMS)
        .toList()

    private fun cart(columns: List<Expression<*>>, isNext: Op<Boolean> = Op.TRUE): Query = ItemTable.select(columns)
        .where { isVisible and ItemTable.shelfId.isNull() and isNext }
        .orderBy(ItemTable.position)

    /** The complete reviews of the visible opinions, by the item. */
    private fun opinionReviewsOf(items: List<Uuid>): Map<Uuid, String?> = if (!facts.shows(ItemTable.opinionReview)) emptyMap() else {
        ItemTable.select(ItemTable.id, ItemTable.opinionReview)
            .where { (ItemTable.id inList items) and ItemTable.opinionReview.isNotNull() }
            .associate { it[ItemTable.id] to it[ItemTable.opinionReview] }
    }

    /** The reads of small items. The date gives the order also when a friend doesn't see it. */
    private fun readsOf(items: List<Uuid>): Map<Uuid, List<SharedRead>> = reads().where { ExperienceTable.itemId inList items }
        .groupBy({ it[ExperienceTable.itemId] }) { it.toRead() }

    /** The next reads of one item, until the [budget] is full. The first one always has a place. */
    private fun readsOf(item: Uuid, skip: Int, budget: Budget): List<SharedRead> = buildList {
        val rows = reads().where { ExperienceTable.itemId eq item }.offset(skip.toLong()).fetchSize(FETCHED_REVIEWS)
        for (row in rows) {
            val read = row.toRead()
            if (!budget.take(1, BYTES_OF_READ + (read.review?.encodeToByteArray()?.size ?: 0).toLong())) break
            add(read)
        }
    }

    private fun reads(): Query = ExperienceTable.select(facts.ofLine + ExperienceTable.itemId).orderBy(*ExperienceTable.newestFirst)

    private fun seasonsOf(items: List<Uuid>): Map<Uuid, List<SharedSeason>> = if (facts.ofSeason.isEmpty()) emptyMap() else {
        SeasonProgressTable.select(facts.ofSeason + SeasonProgressTable.itemId)
            .where { facts.hasVisibleSeasonValue() and (SeasonProgressTable.itemId inList items) }
            .orderBy(SeasonProgressTable.season)
            .groupBy({ it[SeasonProgressTable.itemId] }) { it.toSeason() }
    }

    private fun copiesOf(items: List<Uuid>): Map<Uuid, List<Holding>> = if (facts.ofCopy.isEmpty()) emptyMap() else {
        HoldingTable.select(facts.ofCopy + HoldingTable.itemId)
            .where { HoldingTable.itemId inList items }
            .orderBy(HoldingTable.position)
            .groupBy({ it[HoldingTable.itemId] }) { HoldingTable.holdingOf(it) }
    }

    // From the rows to the model. A column that a switch hides isn't in the row, so `getOrNull` gives `null` for it.

    private fun toItems(rows: List<Row>, reads: Map<Uuid, List<SharedRead>>): List<SharedItem> {
        val ids = rows.map { it.id }
        val reviews = opinionReviewsOf(ids)
        val seasons = seasonsOf(ids)
        val copies = copiesOf(ids)
        return rows.map { row ->
            val item = row.columns
            SharedItem(
                id = row.id,
                kind = item[ItemTable.kind],
                recordId = item[ItemTable.recordId],
                pose = row.pose,
                status = item.toStatus(),
                format = item[ItemTable.format],
                reads = reads[row.id].orEmpty(),
                opinion = opinionOf(item.getOrNull(ItemTable.opinionRatingQuarters)?.toInt(), reviews[row.id]),
                edition = ItemTable.edition.copyOf(item),
                copies = copies[row.id].orEmpty(),
                seasons = seasons[row.id].orEmpty(),
                totalMinutes = item.getOrNull(ItemTable.totalMinutes),
                standingCrop = item[ItemTable.standingCrop]?.toCrop(),
                lyingCrop = item[ItemTable.lyingCrop]?.toCrop(),
                tray = item.getOrNull(ItemTable.tray),
            )
        }
    }

    private fun ResultRow.toStatus(): ItemStatus? = this[ItemTable.builtInStatus]?.let(ItemStatus::BuiltIn)
        ?: this[ItemTable.customStatusId]?.let { ItemStatus.Custom(it.toString()) }

    private fun ResultRow.toRead() = SharedRead(
        date = getOrNull(ExperienceTable.date),
        ratingQuarters = getOrNull(ExperienceTable.ratingQuarters)?.toInt(),
        review = getOrNull(ExperienceTable.review),
        season = getOrNull(ExperienceTable.season),
        venue = getOrNull(ExperienceTable.venue),
        extent = getOrNull(ExperienceTable.extent),
        minutes = getOrNull(ExperienceTable.minutes),
    )

    private fun ResultRow.toSeason() = SharedSeason(
        season = this[SeasonProgressTable.season],
        episodes = this[SeasonProgressTable.episodes],
        opinion = opinionOf(getOrNull(SeasonProgressTable.opinionRatingQuarters)?.toInt(), getOrNull(SeasonProgressTable.opinionReview)),
    )

    /** An opinion without a visible value is absent. */
    private fun opinionOf(ratingQuarters: Int?, review: String?): SharedOpinion? =
        if (ratingQuarters == null && review == null) null else SharedOpinion(ratingQuarters, review)

    private fun bytesOf(text: Column<String?>): CustomFunction<Long?> = CustomLongFunction("octet_length", text)

    private companion object {
        /** What the answer needs beside the facts. The shelf and the stack only give the place and the pose. */
        val PLACE_COLUMNS: List<Column<*>> = listOf<Column<*>>(ItemTable.id, ItemTable.recordId) + VisiblePoses.COLUMNS
        const val FETCHED_ITEMS = 1_000
        const val FETCHED_REVIEWS = 20

        // More than a row without its review needs.
        const val BYTES_OF_READ = 56L
        const val BYTES_OF_SEASON = 32L

        /** Also with an own name of 60 characters and the names of its platform, case, and store. */
        const val BYTES_OF_COPY = 400L
    }
}
