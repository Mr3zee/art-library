package io.github.mr3zee.artlibrary.library.collection

import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.library.CustomStatusTable
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.PrivateNotesTable
import io.github.mr3zee.artlibrary.library.ReadTable
import io.github.mr3zee.artlibrary.library.ShelfTable
import io.github.mr3zee.artlibrary.library.notFound
import io.github.mr3zee.artlibrary.library.parseId
import io.github.mr3zee.artlibrary.library.toKotlin
import io.github.mr3zee.artlibrary.library.toSql
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.ArrayColumnType
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.UuidColumnType
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.anyFrom
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.statements.UpdateBuilder
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import org.jetbrains.exposed.v1.jdbc.upsert

/**
 * The stored library of one account inside a transaction. It never returns an entity of another account.
 *
 * The positions of a list are always 0, 1, 2, and so on. A change of a list writes only the positions
 * that differ.
 */
internal class AccountLibrary(private val transaction: JdbcTransaction, private val accountId: Uuid) {
    // The library. The number of queries doesn't depend on the number of entities.

    fun load(revision: Long): Library {
        val (crate, items) = items(ItemTable.accountId eq accountId).partition { it.place == Place.Crate }
        val lists = items.groupBy({ it.place }, { it.id })
        return Library(
            accountId = accountId,
            shelves = shelfRows().map { row ->
                val id = row[ShelfTable.id]
                Shelf(id, row[ShelfTable.name], lists[Place.OnShelf(id)].orEmpty())
            },
            cart = lists[Place.Cart].orEmpty(),
            items = items,
            customStatuses = customStatuses(),
            revision = revision,
            crate = crate,
        )
    }

    // Items.

    fun item(id: String): Item =
        parseId(id)?.let { items(listOf(it)).singleOrNull() } ?: notFound("This book isn't in your library.")

    fun items(ids: List<Uuid>): List<Item> =
        items((ItemTable.accountId eq accountId) and (ItemTable.id eq anyFrom(ids)))

    /** The items in the crate, the oldest one first. */
    fun crate(): List<Item> = items((ItemTable.accountId eq accountId) and (ItemTable.crated eq true))

    /** Returns the items in the order of their positions. */
    private fun items(condition: Op<Boolean>): List<Item> {
        val rows = ItemTable.selectAll().where { condition }.orderBy(ItemTable.position).toList()
        val reads = ReadTable.selectAll()
            .where { ReadTable.itemId eq anyFrom(rows.map { it[ItemTable.id] }) }
            .orderBy(*ReadTable.newestFirst)
            .groupBy({ it[ReadTable.itemId] }, { it.toRead() })
        val notes = PrivateNotesTable.selectAll()
            .where { PrivateNotesTable.itemId eq anyFrom(rows.map { it[ItemTable.id] }) }
            .associate { it[PrivateNotesTable.itemId] to it[PrivateNotesTable.text] }
        return rows.map { it.toItem(reads[it[ItemTable.id]].orEmpty(), notes[it[ItemTable.id]]) }
    }

    /** The item with this edition, also in the crate, or `null`. */
    fun itemWithEdition(editionId: Uuid): Item? =
        items((ItemTable.accountId eq accountId) and (ItemTable.editionId eq editionId)).singleOrNull()

    fun itemsWithStatus(customStatusId: Uuid): List<Uuid> = ItemTable.select(ItemTable.id)
        .where { (ItemTable.accountId eq accountId) and (ItemTable.customStatusId eq customStatusId) }
        .map { it[ItemTable.id] }

    fun insertItem(item: Item, position: Int) {
        ItemTable.insert {
            it[id] = item.id
            it[ItemTable.accountId] = this@AccountLibrary.accountId
            it[editionId] = item.editionId
            it[shelfId] = item.place.shelfId
            it[ItemTable.position] = position
            it.setStatus(item.status)
            it[format] = item.format
            it[addedAt] = item.addedAt.toSql()
            it[hidden] = item.hidden
        }
    }

    fun updateItem(id: Uuid, body: ItemTable.(UpdateBuilder<*>) -> Unit) {
        ItemTable.update({ ItemTable.id eq id }) { body(it) }
    }

    /** @param text `null` deletes the notes */
    fun setPrivateNotes(itemId: Uuid, text: String?) {
        if (text == null) PrivateNotesTable.deleteWhere { PrivateNotesTable.itemId eq itemId }
        else PrivateNotesTable.upsert(PrivateNotesTable.itemId) {
            it[PrivateNotesTable.itemId] = itemId
            it[PrivateNotesTable.text] = text
        }
    }

    fun place(target: TargetPlace): Place = when (target) {
        TargetPlace.Cart -> Place.Cart
        is TargetPlace.OnShelf -> Place.OnShelf(shelf(target.shelfId))
    }

    fun itemIds(place: Place): List<Uuid> = ItemTable.select(ItemTable.id)
        .where { (ItemTable.accountId eq accountId) and (ItemTable.shelfId eq place.shelfId) and (ItemTable.crated eq (place == Place.Crate)) }
        .orderBy(ItemTable.position)
        .map { it[ItemTable.id] }

    fun setItemOrder(ids: List<Uuid>) = setPositions("item", ids)

    // Reads.

    fun itemWithRead(readId: String): Pair<Item, Read> {
        val id = parseId(readId)
        val itemId = id?.let { ReadTable.select(ReadTable.itemId).where { ReadTable.id eq it }.singleOrNull() }
        val item = itemId?.let { items(listOf(it[ReadTable.itemId])).singleOrNull() }
            ?: notFound("This read doesn't exist.")
        return item to item.reads.single { it.id == id }
    }

    // Shelves.

    fun shelf(id: String): Uuid = parseId(id)?.takeIf { it in shelfIds() } ?: notFound("This shelf doesn't exist.")

    fun shelfIds(): List<Uuid> = shelfRows().map { it[ShelfTable.id] }

    fun insertShelf(id: Uuid, name: String, position: Int) {
        ShelfTable.insert {
            it[ShelfTable.id] = id
            it[ShelfTable.accountId] = this@AccountLibrary.accountId
            it[ShelfTable.name] = name
            it[ShelfTable.position] = position
        }
    }

    fun setShelfOrder(ids: List<Uuid>) = setPositions("shelf", ids)

    private fun shelfRows(): List<ResultRow> =
        ShelfTable.selectAll().where { ShelfTable.accountId eq accountId }.orderBy(ShelfTable.position).toList()

    // Custom statuses.

    fun customStatus(id: String): Uuid = parseId(id)?.takeIf { status -> customStatuses().any { it.id == status } }
        ?: notFound("This status doesn't exist.")

    fun customStatuses(): List<CustomStatus> = CustomStatusTable.selectAll()
        .where { CustomStatusTable.accountId eq accountId }
        .orderBy(CustomStatusTable.sequence)
        .map { CustomStatus(it[CustomStatusTable.id], it[CustomStatusTable.name], it[CustomStatusTable.color]) }

    fun insertCustomStatus(id: Uuid, name: String, color: String) {
        CustomStatusTable.insert {
            it[CustomStatusTable.id] = id
            it[CustomStatusTable.accountId] = this@AccountLibrary.accountId
            it[CustomStatusTable.name] = name
            it[CustomStatusTable.color] = color
        }
    }

    // Changes.

    /** Reads the stored content of [places]. The caller sets the revision. */
    fun changeOf(vararg places: Place, items: List<Item> = emptyList()): LibraryChange {
        val shelfIds = places.filterIsInstance<Place.OnShelf>().map { it.shelfId }.toSet()
        val shelves = if (shelfIds.isEmpty()) emptyList() else shelfRows()
            .filter { it[ShelfTable.id] in shelfIds }
            .map { Shelf(it[ShelfTable.id], it[ShelfTable.name], itemIds(Place.OnShelf(it[ShelfTable.id]))) }
        return LibraryChange(
            revision = 0,
            items = items,
            shelves = shelves,
            cart = if (Place.Cart in places) itemIds(Place.Cart) else null,
            crate = if (Place.Crate in places) crate() else null,
        )
    }

    private fun setPositions(table: String, ids: List<Uuid>) {
        transaction.exec(
            "UPDATE $table SET position = target.number - 1 " +
                "FROM unnest(?::uuid[]) WITH ORDINALITY AS target (id, number) " +
                "WHERE $table.id = target.id AND $table.position <> target.number - 1",
            args = listOf(ArrayColumnType<Uuid, List<Uuid>>(UuidColumnType()) to ids),
        )
    }
}

internal val Place.shelfId: Uuid? get() = (this as? Place.OnShelf)?.shelfId

internal fun UpdateBuilder<*>.setStatus(status: ItemStatus?) {
    this[ItemTable.builtInStatus] = (status as? ItemStatus.BuiltIn)?.status
    this[ItemTable.customStatusId] = (status as? ItemStatus.Custom)?.let { Uuid.parse(it.id) }
}

private fun ResultRow.toItem(reads: List<Read>, privateNotes: String?) = Item(
    id = this[ItemTable.id],
    editionId = this[ItemTable.editionId],
    place = if (this[ItemTable.crated]) Place.Crate else this[ItemTable.shelfId]?.let(Place::OnShelf) ?: Place.Cart,
    status = this[ItemTable.builtInStatus]?.let(ItemStatus::BuiltIn)
        ?: this[ItemTable.customStatusId]?.let { ItemStatus.Custom(it.toString()) },
    format = this[ItemTable.format],
    reads = reads,
    addedAt = this[ItemTable.addedAt].toKotlin(),
    hidden = this[ItemTable.hidden],
    opinion = opinionOf(this[ItemTable.opinionRatingQuarters]?.toInt(), this[ItemTable.opinionReview]),
    privateNotes = privateNotes,
    cratedFrom = this[ItemTable.cratedFromPosition]?.let { index -> oldPlace()?.let { OldPlace(it, index) } },
)

/** Only an item from the cart has no status, so a status without a shelf means that the shelf is gone. */
private fun ResultRow.oldPlace(): Place? {
    val hasStatus = this[ItemTable.builtInStatus] != null || this[ItemTable.customStatusId] != null
    return this[ItemTable.cratedFromShelfId]?.let(Place::OnShelf) ?: Place.Cart.takeUnless { hasStatus }
}

/** Returns `null` without a value. */
internal fun opinionOf(ratingQuarters: Int?, review: String?): Opinion? =
    if (ratingQuarters == null && review == null) null else Opinion(ratingQuarters, review)

private fun ResultRow.toRead() = Read(
    id = this[ReadTable.id],
    date = this[ReadTable.date],
    ratingQuarters = this[ReadTable.ratingQuarters]?.toInt(),
    review = this[ReadTable.review],
)
