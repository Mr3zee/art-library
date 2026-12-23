package io.github.mr3zee.artlibrary.library.sharing

import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.library.CustomStatusTable
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.ReadTable
import io.github.mr3zee.artlibrary.library.ShelfTable
import io.github.mr3zee.artlibrary.library.collection.CustomStatus
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.CustomLongFunction
import org.jetbrains.exposed.v1.core.Join
import org.jetbrains.exposed.v1.core.JoinType
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.count
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.isNotNull
import org.jetbrains.exposed.v1.core.sum
import org.jetbrains.exposed.v1.jdbc.select

/** The limits of `SharedLibraryHeader` and `SharedItem` in the frozen contract `artlibrary.federation.v1`. */
internal object SharedLibraryLimits {
    const val MAX_SHELVES = 500
    const val MAX_ITEMS = 20_000
    const val MAX_READS_OF_ITEM = 1_000

    /** A message has at most 64 MiB. The rest is for the other fields of the answer. */
    const val MAX_BYTES = 64 * 1024 * 1024 - 1024
}

/**
 * The filter for the friends of an account, inside a transaction. It selects only the rows and the columns that a friend can
 * see, so hidden data never leaves the database. One exception: [library] selects all custom statuses and keeps the used
 * ones.
 *
 * The limits count only visible data. Otherwise the error tells a friend that hidden books exist.
 */
internal class VisibleItems(private val accountId: Uuid, private val switches: SharingSwitches) {
    private val isVisible: Op<Boolean> = run {
        val isShown = (ItemTable.accountId eq accountId) and (ItemTable.hidden eq false)
        if (switches.showWishlist) isShown else isShown and ItemTable.shelfId.isNotNull()
    }

    fun edition(itemId: Uuid): Uuid? = ItemTable.select(ItemTable.editionId)
        .where { isVisible and (ItemTable.id eq itemId) }
        .singleOrNull()?.get(ItemTable.editionId)

    /** The number of queries doesn't depend on the number of entities. */
    fun library(ownerDisplayName: String): SharedLibrary {
        val shelves = ShelfTable.select(ShelfTable.id, ShelfTable.name)
            .where { ShelfTable.accountId eq accountId }
            .orderBy(ShelfTable.position)
            .limit(SharedLibraryLimits.MAX_SHELVES + 1)
            .map { it[ShelfTable.id] to it[ShelfTable.name] }
        if (shelves.size > SharedLibraryLimits.MAX_SHELVES) tooLarge()

        val itemsByShelf = items()
        val usedStatuses = itemsByShelf.values.flatten().mapNotNull { (it.status as? ItemStatus.Custom)?.id }.toSet()
        return SharedLibrary(
            ownerDisplayName = ownerDisplayName,
            shelves = shelves.map { (id, name) -> SharedShelf(id, name, itemsByShelf[id].orEmpty()) },
            cart = if (switches.showWishlist) itemsByShelf[null].orEmpty() else null,
            customStatuses = customStatuses().filter { it.id.toString() in usedStatuses },
        )
    }

    /** The key is the shelf, or `null` for the cart. Each list has the order of the owner. */
    private fun items(): Map<Uuid?, List<SharedItem>> {
        val rows = ItemTable
            .select(
                ItemTable.id,
                ItemTable.editionId,
                ItemTable.shelfId,
                ItemTable.builtInStatus,
                ItemTable.customStatusId,
                ItemTable.format,
            )
            .where { isVisible }
            .orderBy(ItemTable.position)
            .limit(SharedLibraryLimits.MAX_ITEMS + 1)
            .toList()
        if (rows.size > SharedLibraryLimits.MAX_ITEMS) tooLarge()

        checkSizeOfReads()
        val reads = reads()
        return rows.groupBy({ it[ItemTable.shelfId] }) { row ->
            SharedItem(
                id = row[ItemTable.id],
                editionId = row[ItemTable.editionId],
                status = row[ItemTable.builtInStatus]?.let(ItemStatus::BuiltIn)
                    ?: row[ItemTable.customStatusId]?.let { ItemStatus.Custom(it.toString()) },
                format = row[ItemTable.format],
                reads = reads[row[ItemTable.id]].orEmpty(),
            )
        }
    }

    /** Runs before [reads], because the reads of one account can need more memory than the service has. */
    private fun checkSizeOfReads() {
        val count = ReadTable.id.count()
        val texts = listOfNotNull(
            ReadTable.date.takeIf { switches.showDates },
            ReadTable.review.takeIf { switches.showReviews },
        ).map { CustomLongFunction("octet_length", it).sum() }
        var bytes = 0L
        readsWithItems().select(listOf(count) + texts).where { isVisible }.groupBy(ReadTable.itemId).forEach { row ->
            if (row[count] > SharedLibraryLimits.MAX_READS_OF_ITEM) tooLarge()
            bytes += row[count] * MIN_BYTES_OF_READ + texts.sumOf { row[it] ?: 0 }
        }
        if (bytes > SharedLibraryLimits.MAX_BYTES) tooLarge()
    }

    /** The date gives the order also when a friend doesn't see it. */
    private fun reads(): Map<Uuid, List<SharedRead>> {
        val columns = listOfNotNull(
            ReadTable.itemId,
            ReadTable.date.takeIf { switches.showDates },
            ReadTable.rating.takeIf { switches.showRatings },
            ReadTable.review.takeIf { switches.showReviews },
        )
        return readsWithItems().select(columns).where { isVisible }
            .orderBy(ReadTable.date to SortOrder.DESC, ReadTable.sequence to SortOrder.DESC)
            .groupBy({ it[ReadTable.itemId] }) { row ->
                SharedRead(
                    date = row.getOrNull(ReadTable.date),
                    rating = row.getOrNull(ReadTable.rating)?.toInt(),
                    review = row.getOrNull(ReadTable.review),
                )
            }
    }

    private fun customStatuses(): List<CustomStatus> = CustomStatusTable
        .select(CustomStatusTable.id, CustomStatusTable.name, CustomStatusTable.color)
        .where { CustomStatusTable.accountId eq accountId }
        .orderBy(CustomStatusTable.sequence)
        .map { CustomStatus(it[CustomStatusTable.id], it[CustomStatusTable.name], it[CustomStatusTable.color]) }

    private companion object {
        /** The tag and the length of a message without fields. */
        const val MIN_BYTES_OF_READ = 2
    }
}

internal fun readsWithItems(): Join = ReadTable.join(ItemTable, JoinType.INNER, ReadTable.itemId, ItemTable.id)
