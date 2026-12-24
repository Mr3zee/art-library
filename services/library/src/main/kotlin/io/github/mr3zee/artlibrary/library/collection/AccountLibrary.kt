package io.github.mr3zee.artlibrary.library.collection

import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.CrossedOutLineTable
import io.github.mr3zee.artlibrary.library.CustomStatusTable
import io.github.mr3zee.artlibrary.library.CutStatusItemTable
import io.github.mr3zee.artlibrary.library.CutStatusTable
import io.github.mr3zee.artlibrary.library.ErrorKind
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.OldShelfItemTable
import io.github.mr3zee.artlibrary.library.OldShelfTable
import io.github.mr3zee.artlibrary.library.PrivateNotesTable
import io.github.mr3zee.artlibrary.library.ReadTable
import io.github.mr3zee.artlibrary.library.ShelfTable
import io.github.mr3zee.artlibrary.library.WingTable
import io.github.mr3zee.artlibrary.library.fail
import io.github.mr3zee.artlibrary.library.notFound
import io.github.mr3zee.artlibrary.library.parseId
import io.github.mr3zee.artlibrary.library.toKotlin
import io.github.mr3zee.artlibrary.library.toSql
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.ArrayColumnType
import org.jetbrains.exposed.v1.core.JoinType
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.UuidColumnType
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.anyFrom
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greaterEq
import org.jetbrains.exposed.v1.core.isNotNull
import org.jetbrains.exposed.v1.core.statements.UpdateBuilder
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.batchInsert
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import org.jetbrains.exposed.v1.jdbc.upsert

/**
 * One wing of the stored library of an account, inside a transaction. It never returns an entity of another account or of another wing.
 *
 * The positions of a list are always 0, 1, 2, and so on. A change of a list writes only the positions
 * that differ.
 */
internal class AccountLibrary(private val transaction: JdbcTransaction, private val accountId: Uuid, private val wing: Wing) {
    private fun WingTable.isOwn(): Op<Boolean> = isIn(this@AccountLibrary.accountId, this@AccountLibrary.wing)

    // The library. The number of queries doesn't depend on the number of entities.

    fun load(revision: Long): Library {
        val (crate, items) = items(ItemTable.isOwn()).partition { it.place == Place.Crate }
        val lists = items.groupBy({ it.place }, { it.id })
        val handOrders = handOrders()
        return Library(
            accountId = accountId,
            wing = wing,
            shelves = shelfRows().map { row ->
                val id = row[ShelfTable.id]
                Shelf(id, row[ShelfTable.name], lists[Place.OnShelf(id)].orEmpty(), handOrders[id].orEmpty())
            },
            cart = lists[Place.Cart].orEmpty(),
            items = items,
            customStatuses = customStatuses(),
            revision = revision,
            crate = crate,
            oldShelves = oldShelves(),
            cutStatuses = cutStatuses(),
        )
    }

    // Items.

    fun item(id: String): Item =
        parseId(id)?.let { items(listOf(it)).singleOrNull() } ?: itemNotFound()

    fun items(ids: List<Uuid>): List<Item> =
        items(ItemTable.isOwn() and (ItemTable.id eq anyFrom(ids)))

    /** The items in the crate, the oldest one first. */
    fun crate(): List<Item> = items(ItemTable.isOwn() and (ItemTable.crated eq true))

    /** Returns the items in the order of their positions. */
    private fun items(condition: Op<Boolean>): List<Item> {
        val rows = ItemTable.selectAll().where { condition }.orderBy(ItemTable.position).toList()
        val ids = rows.map { it[ItemTable.id] }
        val reads = ReadTable.selectAll()
            .where { ReadTable.itemId eq anyFrom(ids) }
            .orderBy(*ReadTable.newestFirst)
            .groupBy { it[ReadTable.itemId] }
        val notes = PrivateNotesTable.selectAll()
            .where { PrivateNotesTable.itemId eq anyFrom(ids) }
            .associate { it[PrivateNotesTable.itemId] to it[PrivateNotesTable.text] }
        val crossedOut = CrossedOutLineTable.selectAll()
            .where { CrossedOutLineTable.itemId eq anyFrom(ids) }
            .orderBy(*CrossedOutLineTable.inCardOrder)
            .groupBy { it[CrossedOutLineTable.itemId] }
        return rows.map { row ->
            val id = row[ItemTable.id]
            val ownReads = reads[id].orEmpty()
            row.toItem(ownReads.map { it.toRead() }, notes[id])
                .copy(crossedOut = crossedOut[id].orEmpty().map { line -> line.toCrossedOutLine(ownReads) })
        }
    }

    /** The item with this record, also in the crate, or `null`. */
    fun itemWithRecord(kind: ItemKind, recordId: Uuid): Item? =
        items(ItemTable.isOwn() and (ItemTable.kind eq kind) and (ItemTable.recordId eq recordId)).singleOrNull()

    /** `null` when the item stands or isn't here. */
    fun stackOf(itemId: Uuid): Uuid? =
        ItemTable.select(ItemTable.stackId).where { ItemTable.isOwn() and (ItemTable.id eq itemId) }.singleOrNull()?.get(ItemTable.stackId)

    fun itemsWithStatus(customStatusId: Uuid): List<Uuid> = ItemTable.select(ItemTable.id)
        .where { ItemTable.isOwn() and (ItemTable.customStatusId eq customStatusId) }
        .map { it[ItemTable.id] }

    fun insertItem(item: Item, position: Int) {
        ItemTable.insert {
            it[id] = item.id
            it[ItemTable.accountId] = this@AccountLibrary.accountId
            it[wing] = this@AccountLibrary.wing
            it[kind] = item.kind
            it[recordId] = item.recordId
            it[shelfId] = item.place.shelfId
            it[ItemTable.position] = position
            it.setStatus(item.status)
            it[format] = item.format
            it[addedAt] = item.addedAt.toSql()
            it[hidden] = item.hidden
            it[stackId] = item.stackId
        }
    }

    fun updateItem(id: Uuid, body: ItemTable.(UpdateBuilder<*>) -> Unit) {
        ItemTable.update({ ItemTable.id eq id }) { body(it) }
    }

    /** @param opinion `null` deletes the opinion */
    fun setOpinion(itemId: Uuid, opinion: Opinion?) = updateItem(itemId) {
        it[opinionRatingQuarters] = opinion?.ratingQuarters?.toShort()
        it[opinionReview] = opinion?.review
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
        .where { ItemTable.isOwn() and (ItemTable.shelfId eq place.shelfId) and (ItemTable.crated eq (place == Place.Crate)) }
        .orderBy(ItemTable.position)
        .map { it[ItemTable.id] }

    fun setItemOrder(ids: List<Uuid>) = setPositions("item", ids)

    // Reads.

    fun itemWithRead(readId: String): Pair<Item, Read> {
        val id = parseId(readId)
        val itemId = id?.let { ReadTable.select(ReadTable.itemId).where { ReadTable.id eq it }.singleOrNull() }
        val item = itemId?.let { items(listOf(it[ReadTable.itemId])).singleOrNull() }
            ?: readNotFound()
        return item to item.reads.single { it.id == id }
    }

    /** @param sequence the place among the reads with the same date, or `null` for the first one */
    fun insertRead(id: Uuid, itemId: Uuid, values: ReadValues, sequence: Long? = null) {
        ReadTable.insert {
            it[ReadTable.id] = id
            it[ReadTable.itemId] = itemId
            it.setRead(values)
            if (sequence != null) it[ReadTable.sequence] = sequence
        }
    }

    private fun sequenceOf(readId: Uuid): Long =
        ReadTable.select(ReadTable.sequence).where { ReadTable.id eq readId }.single()[ReadTable.sequence]

    // Crossed-out lines.

    fun itemWithLine(lineId: String): Pair<Item, CrossedOutLine> {
        val id = parseId(lineId)
        val itemId = id?.let {
            CrossedOutLineTable.select(CrossedOutLineTable.itemId).where { CrossedOutLineTable.id eq it }.singleOrNull()
        }
        val item = itemId?.let { items(listOf(it[CrossedOutLineTable.itemId])).singleOrNull() }
            ?: lineNotFound()
        return item to item.crossedOut.single { it.id == id }
    }

    fun countOfLines(itemId: Uuid): Long =
        CrossedOutLineTable.select(CrossedOutLineTable.id).where { CrossedOutLineTable.itemId eq itemId }.count()

    fun insertLine(itemId: Uuid, read: Read) = insertLine(itemId, CrossedOutKind.READ) {
        it[date] = read.date
        it[ratingQuarters] = read.ratingQuarters?.toShort()
        it[text] = read.review
        it[readSequence] = sequenceOf(read.id)
    }

    fun insertLine(itemId: Uuid, opinion: Opinion) = insertLine(itemId, CrossedOutKind.OPINION) {
        it[ratingQuarters] = opinion.ratingQuarters?.toShort()
        it[text] = opinion.review
    }

    fun insertLine(itemId: Uuid, privateNotes: String) = insertLine(itemId, CrossedOutKind.NOTES) { it[text] = privateNotes }

    private fun insertLine(itemId: Uuid, kind: CrossedOutKind, content: CrossedOutLineTable.(UpdateBuilder<*>) -> Unit) {
        CrossedOutLineTable.insert {
            it[id] = Uuid.random()
            it[CrossedOutLineTable.itemId] = itemId
            it[CrossedOutLineTable.kind] = kind
            content(it)
        }
    }

    fun deleteLine(id: Uuid) {
        CrossedOutLineTable.deleteWhere { CrossedOutLineTable.id eq id }
    }

    /** The old sequence of a crossed-out read. `null` when the card still has the read: then the line is an older text of it. */
    fun freeSequenceOf(lineId: Uuid): Long? {
        val line = CrossedOutLineTable.select(CrossedOutLineTable.itemId, CrossedOutLineTable.readSequence)
            .where { CrossedOutLineTable.id eq lineId }.single()
        val sequence = line[CrossedOutLineTable.readSequence] ?: return null
        val isTaken = ReadTable.select(ReadTable.id)
            .where { (ReadTable.itemId eq line[CrossedOutLineTable.itemId]) and (ReadTable.sequence eq sequence) }
            .count() > 0
        return sequence.takeUnless { isTaken }
    }

    // Shelves.

    fun shelf(id: String): Uuid = ShelfTable.ownId(id, "This shelf is in another room.") { shelfNotFound() }

    /** @param inOtherWing the message for an entity of the account in another wing */
    private fun WingTable.ownId(text: String, inOtherWing: String, onMissing: () -> Nothing): Uuid {
        val id = parseId(text) ?: onMissing()
        return when (wingOf(this@AccountLibrary.accountId, id)) {
            this@AccountLibrary.wing -> id
            null -> onMissing()
            else -> fail(ErrorKind.WRONG_STATE, inOtherWing)
        }
    }

    fun shelfIds(): List<Uuid> = shelfRows().map { it[ShelfTable.id] }

    fun insertShelf(id: Uuid, name: String, position: Int) {
        ShelfTable.insert {
            it[ShelfTable.id] = id
            it[ShelfTable.accountId] = this@AccountLibrary.accountId
            it[ShelfTable.wing] = this@AccountLibrary.wing
            it[ShelfTable.name] = name
            it[ShelfTable.position] = position
        }
    }

    fun setShelfOrder(ids: List<Uuid>) = setPositions("shelf", ids)

    private fun shelfRows(): List<ResultRow> =
        ShelfTable.selectAll().where { ShelfTable.isOwn() }.orderBy(ShelfTable.position).toList()

    // The order that the user made by hand (P-126). All items of a shelf have a hand position, or none.

    /** The orders by the ID of the shelf. A shelf whose present order is the one of the user isn't there. */
    fun handOrders(): Map<Uuid, List<Uuid>> = ItemTable.select(ItemTable.shelfId, ItemTable.id)
        .where { ItemTable.isOwn() and ItemTable.handPosition.isNotNull() }
        .orderBy(ItemTable.handPosition)
        .groupBy({ checkNotNull(it[ItemTable.shelfId]) }, { it[ItemTable.id] })

    fun setHandOrder(ids: List<Uuid>) = setPositions("item", ids, column = "hand_position")

    /** Makes the present order of these places the one of the user. */
    fun forgetHandOrder(vararg places: Place) {
        val shelfIds = places.mapNotNull { it.shelfId }
        ItemTable.update({
            ItemTable.isOwn() and (ItemTable.shelfId eq anyFrom(shelfIds)) and ItemTable.handPosition.isNotNull()
        }) { it[handPosition] = null }
    }

    // Old shelves (P-126).

    var hasNewOldShelves = false
        private set

    /** Only a book that isn't in the crate comes back to a shelf. */
    fun oldShelves(): List<OldShelf> {
        val books = OldShelfItemTable.join(ItemTable, JoinType.INNER, OldShelfItemTable.itemId, ItemTable.id)
            .select(OldShelfItemTable.oldShelfId, OldShelfItemTable.itemId)
            .where { ItemTable.isOwn() and (ItemTable.crated eq false) }
            .orderBy(OldShelfItemTable.position)
            .groupBy({ it[OldShelfItemTable.oldShelfId] }, { it[OldShelfItemTable.itemId] })
        return OldShelfTable.selectAll().where { OldShelfTable.isOwn() }.orderBy(OldShelfTable.sequence).map {
            val id = it[OldShelfTable.id]
            OldShelf(id, it[OldShelfTable.name], books[id].orEmpty(), it[OldShelfTable.position])
        }
    }

    /** @param position the old place among the shelves. @param books the items with their old positions, also in the crate */
    fun insertOldShelf(name: String, position: Int, books: Map<Uuid, Int>) {
        hasNewOldShelves = true
        val shelfId = Uuid.random()
        OldShelfTable.insert {
            it[id] = shelfId
            it[accountId] = this@AccountLibrary.accountId
            it[wing] = this@AccountLibrary.wing
            it[OldShelfTable.name] = name
            it[OldShelfTable.position] = position
        }
        OldShelfItemTable.batchInsert(books.entries, shouldReturnGeneratedValues = false) { (item, itemPosition) ->
            this[OldShelfItemTable.oldShelfId] = shelfId
            this[OldShelfItemTable.itemId] = item
            this[OldShelfItemTable.position] = itemPosition
        }
    }

    fun shelfName(id: Uuid): String = ShelfTable.select(ShelfTable.name).where { ShelfTable.id eq id }.single()[ShelfTable.name]

    /** The old positions of the items that are in the crate now. */
    fun cratedBooksOf(oldShelfId: Uuid): Map<Uuid, Int> =
        OldShelfItemTable.join(ItemTable, JoinType.INNER, OldShelfItemTable.itemId, ItemTable.id)
            .select(OldShelfItemTable.itemId, OldShelfItemTable.position)
            .where { (OldShelfItemTable.oldShelfId eq oldShelfId) and (ItemTable.crated eq true) }
            .associate { it[OldShelfItemTable.itemId] to it[OldShelfItemTable.position] }

    /** The user moved the item, so it doesn't come back with a shelf any more. */
    fun forgetOldShelvesOf(itemId: Uuid) {
        if (OldShelfItemTable.deleteWhere { OldShelfItemTable.itemId eq itemId } > 0) hasNewOldShelves = true
    }

    /**
     * Deletes the label. When its [books] came back with the shelf, they don't stand any more where a later deletion of a shelf put them, so they
     * don't come back with the later shelf.
     */
    fun deleteOldShelf(id: Uuid, books: List<Uuid> = emptyList()) {
        hasNewOldShelves = true
        val sequence = OldShelfTable.select(OldShelfTable.sequence).where { OldShelfTable.id eq id }.single()[OldShelfTable.sequence]
        val later = OldShelfTable.select(OldShelfTable.id)
            .where { OldShelfTable.isOwn() and (OldShelfTable.sequence greaterEq sequence) }
            .map { it[OldShelfTable.id] }
        OldShelfItemTable.deleteWhere { (itemId eq anyFrom(books)) and (oldShelfId eq anyFrom(later)) }
        OldShelfTable.deleteWhere { OldShelfTable.id eq id }
    }

    // Cut statuses (P-126).

    var hasNewCutStatuses = false
        private set

    fun cutStatuses(): List<CutStatus> {
        val books = CutStatusItemTable.join(CutStatusTable, JoinType.INNER, CutStatusItemTable.cutStatusId, CutStatusTable.id)
            .select(CutStatusItemTable.cutStatusId, CutStatusItemTable.itemId)
            .where { CutStatusTable.isOwn() }
            .orderBy(CutStatusItemTable.itemId)
            .groupBy({ it[CutStatusItemTable.cutStatusId] }, { it[CutStatusItemTable.itemId] })
        return CutStatusTable.selectAll().where { CutStatusTable.isOwn() }.orderBy(CutStatusTable.sequence).map {
            val id = it[CutStatusTable.id]
            CutStatus(id, it[CutStatusTable.name], it[CutStatusTable.color], books[id].orEmpty())
        }
    }

    /** Copies the status and its [books]. The caller deletes the status. */
    fun insertCutStatus(customStatusId: Uuid, books: List<Uuid>) {
        hasNewCutStatuses = true
        val status = CustomStatusTable.selectAll().where { CustomStatusTable.id eq customStatusId }.single()
        val cutId = Uuid.random()
        CutStatusTable.insert {
            it[id] = cutId
            it[accountId] = this@AccountLibrary.accountId
            it[wing] = this@AccountLibrary.wing
            it[name] = status[CustomStatusTable.name]
            it[color] = status[CustomStatusTable.color]
            it[statusSequence] = status[CustomStatusTable.sequence]
        }
        CutStatusItemTable.batchInsert(books, shouldReturnGeneratedValues = false) { item ->
            this[CutStatusItemTable.itemId] = item
            this[CutStatusItemTable.cutStatusId] = cutId
        }
    }

    /** Copies the cut status back to its old place among the custom statuses. */
    fun insertCustomStatus(cutStatusId: Uuid) {
        val cut = CutStatusTable.selectAll().where { CutStatusTable.id eq cutStatusId }.single()
        CustomStatusTable.insert {
            it[id] = cutStatusId
            it[accountId] = this@AccountLibrary.accountId
            it[wing] = this@AccountLibrary.wing
            it[name] = cut[CutStatusTable.name]
            it[color] = cut[CutStatusTable.color]
            it[sequence] = cut[CutStatusTable.statusSequence]
        }
    }

    fun deleteCutStatus(cutStatusId: Uuid) {
        hasNewCutStatuses = true
        CutStatusTable.deleteWhere { id eq cutStatusId }
    }

    /** The status of the item changed, so the item doesn't get a cut status back any more. */
    fun forgetCutStatusOf(itemId: Uuid) {
        if (CutStatusItemTable.deleteWhere { CutStatusItemTable.itemId eq itemId } > 0) hasNewCutStatuses = true
    }

    // Custom statuses.

    fun customStatus(id: String): Uuid =
        CustomStatusTable.ownId(id, "This status is in another room.") { statusNotFound() }

    fun customStatuses(): List<CustomStatus> = CustomStatusTable.selectAll()
        .where { CustomStatusTable.isOwn() }
        .orderBy(CustomStatusTable.sequence)
        .map { CustomStatus(it[CustomStatusTable.id], it[CustomStatusTable.name], it[CustomStatusTable.color]) }

    fun insertCustomStatus(id: Uuid, name: String, color: String) {
        CustomStatusTable.insert {
            it[CustomStatusTable.id] = id
            it[CustomStatusTable.accountId] = this@AccountLibrary.accountId
            it[CustomStatusTable.wing] = this@AccountLibrary.wing
            it[CustomStatusTable.name] = name
            it[CustomStatusTable.color] = color
        }
    }

    // Changes.

    /** Reads the stored content of [places]. The caller sets the revision. */
    fun changeOf(vararg places: Place, items: List<Item> = emptyList()): LibraryChange {
        val shelfIds = places.filterIsInstance<Place.OnShelf>().map { it.shelfId }.toSet()
        val handOrders = if (shelfIds.isEmpty()) emptyMap() else handOrders()
        val shelves = if (shelfIds.isEmpty()) emptyList() else shelfRows()
            .filter { it[ShelfTable.id] in shelfIds }
            .map {
                val id = it[ShelfTable.id]
                Shelf(id, it[ShelfTable.name], itemIds(Place.OnShelf(id)), handOrders[id].orEmpty())
            }
        return LibraryChange(
            wing = wing,
            revision = 0,
            items = items,
            shelves = shelves,
            cart = if (Place.Cart in places) itemIds(Place.Cart) else null,
            crate = if (Place.Crate in places) crate() else null,
        )
    }

    private fun setPositions(table: String, ids: List<Uuid>, column: String = "position") {
        transaction.exec(
            "UPDATE $table SET $column = target.number - 1 " +
                "FROM unnest(?::uuid[]) WITH ORDINALITY AS target (id, number) " +
                "WHERE $table.id = target.id AND $table.$column IS DISTINCT FROM target.number - 1",
            args = listOf(ArrayColumnType<Uuid, List<Uuid>>(UuidColumnType()) to ids),
        )
    }
}

internal fun itemNotFound(): Nothing = notFound("This book isn't in your library.")

internal fun readNotFound(): Nothing = notFound("This read doesn't exist.")

internal fun lineNotFound(): Nothing = notFound("This crossed-out line doesn't exist.")

internal fun shelfNotFound(): Nothing = notFound("This shelf doesn't exist.")

internal fun statusNotFound(): Nothing = notFound("This status doesn't exist.")

internal val Place.shelfId: Uuid? get() = (this as? Place.OnShelf)?.shelfId

internal fun UpdateBuilder<*>.setStatus(status: ItemStatus?) {
    this[ItemTable.builtInStatus] = (status as? ItemStatus.BuiltIn)?.status
    this[ItemTable.customStatusId] = (status as? ItemStatus.Custom)?.let { Uuid.parse(it.id) }
}

private fun ResultRow.toItem(reads: List<Read>, privateNotes: String?) = Item(
    id = this[ItemTable.id],
    kind = this[ItemTable.kind],
    recordId = this[ItemTable.recordId],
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
    stackId = this[ItemTable.stackId],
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

internal fun UpdateBuilder<*>.setRead(values: ReadValues) {
    this[ReadTable.date] = values.date
    this[ReadTable.ratingQuarters] = values.ratingQuarters?.toShort()
    this[ReadTable.review] = values.review
}

/** @param reads the reads of the same item */
private fun ResultRow.toCrossedOutLine(reads: List<ResultRow>) = CrossedOutLine(
    id = this[CrossedOutLineTable.id],
    kind = this[CrossedOutLineTable.kind],
    date = this[CrossedOutLineTable.date],
    ratingQuarters = this[CrossedOutLineTable.ratingQuarters]?.toInt(),
    text = this[CrossedOutLineTable.text],
    readsAbove = this[CrossedOutLineTable.readSequence]?.let { sequence -> reads.count { it.isAbove(this[CrossedOutLineTable.date], sequence) } } ?: 0,
)

/** The order of [ReadTable.newestFirst]. A read is above an older text of itself. */
private fun ResultRow.isAbove(date: String?, sequence: Long): Boolean {
    val order = compareValues(this[ReadTable.date], date)
    return if (order == 0) this[ReadTable.sequence] >= sequence else order > 0
}
