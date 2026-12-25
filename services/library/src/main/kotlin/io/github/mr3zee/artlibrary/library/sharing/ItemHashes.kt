package io.github.mr3zee.artlibrary.library.sharing

import io.github.mr3zee.artlibrary.library.ExperienceTable
import io.github.mr3zee.artlibrary.library.HoldingTable
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.SeasonProgressTable
import java.nio.ByteBuffer
import java.security.MessageDigest
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.BinaryColumnType
import org.jetbrains.exposed.v1.core.Column
import org.jetbrains.exposed.v1.core.CustomFunction
import org.jetbrains.exposed.v1.core.Expression
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.stringLiteral
import org.jetbrains.exposed.v1.jdbc.select

/**
 * The hash of each visible item. It changes exactly when a friend can see a change of the item:
 * - It covers each fact that [facts] shows, so each visible change reaches the friend.
 * - The pose isn't here, because it depends on another item. [SharedOutline.poses] has it.
 * - A fact that a friend doesn't see is the same as an absent one, so no hidden change shows in the hash.
 *
 * The database makes the hash of each review, so the reviews of a large library never leave it here.
 */
internal class ItemHashes(private val facts: VisibleFacts) {
    private val hashedTexts: Map<Column<*>, Expression<*>> =
        listOf(ItemTable.opinionReview, ExperienceTable.review, SeasonProgressTable.opinionReview).associate { it to hashOf(it) }

    /** The columns that [of] needs in the row of an item. */
    val columns: List<Expression<*>> = facts.ofItem.toHashed()

    fun of(item: ResultRow, lists: Lists): ByteArray = Hash().apply {
        val id = item[ItemTable.id]
        add(id.toByteArray())
        addFacts(item, VisibleFacts.FACTS_OF_ITEM)
        add(lists.lines[id])
        add(lists.seasons[id])
        add(lists.copies[id])
    }.finish()

    /** One hash for each item that has at least one visible line, season, or copy. */
    class Lists(val lines: Map<Uuid, ByteArray>, val seasons: Map<Uuid, ByteArray>, val copies: Map<Uuid, ByteArray>)

    fun listsOf(items: List<Uuid>) = Lists(
        lines = hashesOf(
            items, ExperienceTable.itemId, VisibleFacts.FACTS_OF_LINE, facts.ofLine, ExperienceTable.newestFirst, SharedLibraryLimits.MAX_READS_OF_ITEM,
        ),
        seasons = if (facts.ofSeason.isEmpty()) emptyMap() else hashesOf(
            items, SeasonProgressTable.itemId, VisibleFacts.FACTS_OF_SEASON, facts.ofSeason, arrayOf(SeasonProgressTable.season to SortOrder.ASC),
            SharedLibraryLimits.MAX_SEASONS_OF_ITEM, facts.hasVisibleSeasonValue(),
        ),
        copies = if (facts.ofCopy.isEmpty()) emptyMap() else hashesOf(
            items, HoldingTable.itemId, VisibleFacts.FACTS_OF_COPY, facts.ofCopy, arrayOf(HoldingTable.position to SortOrder.ASC), Int.MAX_VALUE,
        ),
    )

    /**
     * Makes one hash of all rows of an item in a side table.
     *
     * @param all the facts of the table. The hash has a place for each one, also when [visible] doesn't have it.
     */
    private fun hashesOf(
        items: List<Uuid>,
        itemId: Column<Uuid>,
        all: List<Column<*>>,
        visible: List<Column<*>>,
        order: Array<Pair<Expression<*>, SortOrder>>,
        maxRows: Int,
        condition: Op<Boolean> = Op.TRUE,
    ): Map<Uuid, ByteArray> {
        val hashes = HashMap<Uuid, Hash>()
        val counts = HashMap<Uuid, Int>()
        itemId.table.select(listOf<Expression<*>>(itemId) + visible.toHashed())
            .where { condition and (itemId inList items) }
            .orderBy(itemId to SortOrder.ASC, *order)
            .fetchSize(FETCHED_ROWS)
            .forEach { row ->
                if (counts.merge(row[itemId], 1, Int::plus)!! > maxRows) tooLarge()
                hashes.getOrPut(row[itemId], ::Hash).addFacts(row, all)
            }
        return hashes.mapValues { (_, hash) -> hash.finish() }
    }

    private fun Hash.addFacts(row: ResultRow, all: List<Column<*>>) {
        for (fact in all) add(row.getOrNull(hashedTexts[fact] ?: fact))
    }

    private fun List<Column<*>>.toHashed(): List<Expression<*>> = map { hashedTexts[it] ?: it }

    private fun hashOf(text: Column<String?>): Expression<*> {
        val utf8 = CustomFunction("convert_to", BinaryColumnType(HASH_BYTES), text, stringLiteral("UTF8"))
        return CustomFunction("sha256", BinaryColumnType(HASH_BYTES), utf8)
    }

    private companion object {
        const val HASH_BYTES = 32
        const val FETCHED_ROWS = 1_000
    }
}

/** A SHA-256 hash over values. An absent value is different from an empty one, and the length of each value counts. */
private class Hash {
    private val digest = MessageDigest.getInstance("SHA-256")

    fun add(value: Any?) {
        val bytes = value as? ByteArray ?: value?.toString()?.encodeToByteArray()
        digest.update(ByteBuffer.allocate(Int.SIZE_BYTES).putInt(bytes?.size ?: -1).array())
        bytes?.let(digest::update)
    }

    fun finish(): ByteArray = digest.digest().copyOf(ENTRY_BYTES)

    private companion object {
        const val ENTRY_BYTES = 16
    }
}
