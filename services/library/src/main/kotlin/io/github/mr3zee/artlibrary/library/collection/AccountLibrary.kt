package io.github.mr3zee.artlibrary.library.collection

import io.github.mr3zee.artlibrary.domain.Copies
import io.github.mr3zee.artlibrary.domain.CoverCrop
import io.github.mr3zee.artlibrary.domain.FrontCrop
import io.github.mr3zee.artlibrary.domain.GameCopy
import io.github.mr3zee.artlibrary.domain.Holding
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.CrossedOutLineTable
import io.github.mr3zee.artlibrary.library.CustomStatusTable
import io.github.mr3zee.artlibrary.library.CutStatusItemTable
import io.github.mr3zee.artlibrary.library.CutStatusTable
import io.github.mr3zee.artlibrary.library.ErrorKind
import io.github.mr3zee.artlibrary.library.GameCopyColumns
import io.github.mr3zee.artlibrary.library.HoldingTable
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.OldShelfItemTable
import io.github.mr3zee.artlibrary.library.OldShelfTable
import io.github.mr3zee.artlibrary.library.PrivateNotesTable
import io.github.mr3zee.artlibrary.library.ExperienceTable
import io.github.mr3zee.artlibrary.library.SeasonProgressTable
import io.github.mr3zee.artlibrary.library.ShelfTable
import io.github.mr3zee.artlibrary.library.WingTable
import io.github.mr3zee.artlibrary.library.fail
import io.github.mr3zee.artlibrary.library.notFound
import io.github.mr3zee.artlibrary.library.parseId
import io.github.mr3zee.artlibrary.library.toCoverCrops
import io.github.mr3zee.artlibrary.library.toKotlin
import io.github.mr3zee.artlibrary.library.toSql
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.ArrayColumnType
import org.jetbrains.exposed.v1.core.Column
import org.jetbrains.exposed.v1.core.IntegerColumnType
import org.jetbrains.exposed.v1.core.JoinType
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.core.UuidColumnType
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.anyFrom
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greaterEq
import org.jetbrains.exposed.v1.core.isNotNull
import org.jetbrains.exposed.v1.core.statements.UpdateBuilder
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.Query
import org.jetbrains.exposed.v1.jdbc.batchInsert
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update

/**
 * One wing of the stored library of an account, inside a transaction. It never returns an entity of another account or of another wing.
 *
 * The positions of a list are always 0, 1, 2, and so on. A change of a list writes only the positions
 * that differ.
 */
internal class AccountLibrary(private val transaction: JdbcTransaction, private val accountId: Uuid, val wing: Wing) {
    private fun WingTable.isOwn(): Op<Boolean> = isIn(this@AccountLibrary.accountId, this@AccountLibrary.wing)

    val deliveries = AccountDeliveries(accountId, wing)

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
            cartTrays = items.filter { it.place == Place.Cart }.map { checkNotNull(it.tray) },
            items = items,
            customStatuses = customStatuses(),
            revision = revision,
            crate = crate,
            oldShelves = oldShelves(),
            cutStatuses = cutStatuses(),
            deliveries = deliveries.all(),
        )
    }

    // Items.

    fun item(id: String): Item =
        parseId(id)?.let { items(listOf(it)).singleOrNull() } ?: itemNotFound()

    fun items(ids: List<Uuid>): List<Item> =
        items(ItemTable.isOwn() and (ItemTable.id eq anyFrom(ids)))

    /** The items in the crate, the oldest one first. */
    fun crate(): List<Item> = items(ItemTable.isOwn() and (ItemTable.crated eq true))

    /**
     * A user can have thousands of books, and each column costs time in each row. So the wing of the books doesn't read [notForBooks], and the
     * conversion of a row must not need these columns for a book.
     */
    private fun Table.selectFactsOfWing(notForBooks: List<Column<*>>): Query = if (wing == Wing.BOOKS) select(columns - notForBooks) else selectAll()

    /** Returns the items in the order of their positions. */
    private fun items(condition: Op<Boolean>): List<Item> {
        val rows = ItemTable.selectFactsOfWing(ItemTable.notForBooks).where { condition }.orderBy(ItemTable.position).toList()
        val ids = rows.map { it[ItemTable.id] }
        val experiences = ExperienceTable.selectFactsOfWing(ExperienceTable.notForBooks)
            .where { ExperienceTable.itemId eq anyFrom(ids) }
            .orderBy(*ExperienceTable.newestFirst)
            .groupBy { it[ExperienceTable.itemId] }
        val notes = PrivateNotesTable.selectAll()
            .where { PrivateNotesTable.itemId eq anyFrom(ids) }
            .groupBy({ it[PrivateNotesTable.itemId] }) { it[PrivateNotesTable.season] to it[PrivateNotesTable.text] }
        val crossedOut = CrossedOutLineTable.selectFactsOfWing(CrossedOutLineTable.notForBooks)
            .where { CrossedOutLineTable.itemId eq anyFrom(ids) }
            .orderBy(*CrossedOutLineTable.inCardOrder)
            .groupBy { it[CrossedOutLineTable.itemId] }
        val holdings = holdingsOf(if (wing == Wing.BOOKS) emptyList() else ids)
        val progress = progressOf(if (wing == Wing.VIDEO) rows.filter { it[ItemTable.kind] == ItemKind.SERIES }.map { it[ItemTable.id] } else emptyList())
        return rows.map { row ->
            val id = row[ItemTable.id]
            val ownExperiences = experiences[id].orEmpty()
            val ownNotes = notes[id].orEmpty().toMap()
            val item = row.toItem(ownExperiences.map { it.toExperience() }, ownNotes[null])
            item.copy(
                crossedOut = crossedOut[id].orEmpty().map { line -> line.toCrossedOutLine(ownExperiences) },
                holdings = holdings[id].orEmpty(),
                seasons = if (item.kind == ItemKind.SERIES) progress[id].orEmpty().withNotes(ownNotes) else emptyList(),
            )
        }
    }

    /** Without an item that can have copies, it needs no query. */
    private fun holdingsOf(ids: List<Uuid>): Map<Uuid, List<Holding>> = if (ids.isEmpty()) emptyMap() else HoldingTable.selectAll()
        .where { HoldingTable.itemId eq anyFrom(ids) }
        .orderBy(HoldingTable.position)
        .groupBy({ it[HoldingTable.itemId] }) { HoldingTable.holdingOf(it) }

    /** Without a series, it needs no query. */
    private fun progressOf(ids: List<Uuid>): Map<Uuid, List<SeasonProgress>> = if (ids.isEmpty()) emptyMap() else SeasonProgressTable.selectAll()
        .where { SeasonProgressTable.itemId eq anyFrom(ids) }
        .groupBy({ it[SeasonProgressTable.itemId] }) {
            SeasonProgress(
                season = it[SeasonProgressTable.season],
                episodes = it[SeasonProgressTable.episodes],
                opinion = opinionOf(it[SeasonProgressTable.opinionRatingQuarters]?.toInt(), it[SeasonProgressTable.opinionReview]),
            )
        }

    private fun List<SeasonProgress>.withNotes(notes: Map<Int?, String>): List<SeasonProgress> {
        val withoutProgress = notes.keys.filterNotNull() - map { it.season }.toSet()
        return (this + withoutProgress.map { SeasonProgress(it) }).map { it.copy(privateNotes = notes[it.season]) }.sortedBy { it.season }
    }

    /** The item with this record, also in the crate, or `null`. */
    fun itemWithRecord(kind: ItemKind, recordId: Uuid): Item? =
        items(ItemTable.isOwn() and (ItemTable.kind eq kind) and (ItemTable.recordId eq recordId)).singleOrNull()

    /** The ones of [records] that the wing has, also in the crate. */
    fun ownRecords(records: List<Uuid>): Set<Uuid> = ItemTable.select(ItemTable.recordId)
        .where { ItemTable.isOwn() and (ItemTable.recordId eq anyFrom(records)) }
        .mapTo(mutableSetOf()) { it[ItemTable.recordId] }

    /** `null` when the item stands or isn't here. */
    fun stackOf(itemId: Uuid): Uuid? =
        ItemTable.select(ItemTable.stackId).where { ItemTable.isOwn() and (ItemTable.id eq itemId) }.singleOrNull()?.get(ItemTable.stackId)

    fun itemsWithStatus(customStatusId: Uuid): List<Uuid> = ItemTable.select(ItemTable.id)
        .where { ItemTable.isOwn() and (ItemTable.customStatusId eq customStatusId) }
        .map { it[ItemTable.id] }

    /** An item that goes into the crate at once has no old place: the user chooses one when it comes out. */
    fun insertItem(item: Item, position: Int) {
        val isCrated = item.place == Place.Crate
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
            it[faceOut] = item.faceOut
            it[tray] = item.tray
            it.setGameCopy(edition, item.edition)
            it[crated] = isCrated
            it[cratedFromPosition] = if (isCrated) Int.MAX_VALUE else null
        }
    }

    fun updateItem(id: Uuid, body: ItemTable.(UpdateBuilder<*>) -> Unit) {
        ItemTable.update({ ItemTable.id eq id }) { body(it) }
    }

    /** @param opinion `null` deletes the opinion. @param season `null` for the complete work */
    fun setOpinion(item: Item, season: Int?, opinion: Opinion?) {
        if (season != null) setProgress(item, SeasonProgress(season, item.episodesSeen(season), opinion))
        else updateItem(item.id) {
            it[opinionRatingQuarters] = opinion?.ratingQuarters?.toShort()
            it[opinionReview] = opinion?.review
        }
    }

    fun setEpisodesSeen(item: Item, season: Int, episodes: Int) = setProgress(item, SeasonProgress(season, episodes, item.opinionOf(season)))

    /** A season without a value has no row. The notes of the season are in their own table and stay. */
    private fun setProgress(item: Item, progress: SeasonProgress) {
        SeasonProgressTable.deleteWhere { (itemId eq item.id) and (season eq progress.season) }
        if (progress.episodes == 0 && progress.opinion == null) return
        SeasonProgressTable.insert {
            it[itemId] = item.id
            it[season] = progress.season
            it[episodes] = progress.episodes
            it[opinionRatingQuarters] = progress.opinion?.ratingQuarters?.toShort()
            it[opinionReview] = progress.opinion?.review
        }
    }

    /** @param notes `null` deletes the notes. @param season `null` for the complete work */
    fun setPrivateNotes(item: Item, season: Int?, notes: String?) {
        PrivateNotesTable.deleteWhere { (itemId eq item.id) and (PrivateNotesTable.season eq season) }
        if (notes != null) PrivateNotesTable.insert {
            it[itemId] = item.id
            it[kind] = item.kind
            it[PrivateNotesTable.season] = season
            it[text] = notes
        }
    }

    fun setCopies(item: Item, copies: Copies) {
        updateItem(item.id) { it.setGameCopy(edition, copies.edition) }
        HoldingTable.deleteWhere { itemId eq item.id }
        HoldingTable.batchInsert(copies.holdings.withIndex(), shouldReturnGeneratedValues = false) { (index, holding) ->
            this[HoldingTable.itemId] = item.id
            this[HoldingTable.kind] = item.kind
            this[HoldingTable.position] = index
            this[HoldingTable.medium] = (holding as? Holding.Video)?.medium
            setGameCopy(HoldingTable.game, (holding as? Holding.Game)?.copy)
        }
    }

    fun place(target: TargetPlace): Place = when (target) {
        TargetPlace.Cart -> Place.Cart
        is TargetPlace.OnShelf -> Place.OnShelf(shelf(target.shelfId))
        TargetPlace.Crate -> Place.Crate
    }

    fun itemIds(place: Place): List<Uuid> = ItemTable.select(ItemTable.id)
        .where { ItemTable.isOwn() and (ItemTable.shelfId eq place.shelfId) and (ItemTable.crated eq (place == Place.Crate)) }
        .orderBy(ItemTable.position)
        .map { it[ItemTable.id] }

    fun setItemOrder(ids: List<Uuid>) = setPositions("item", ids)

    /** The items on the wishlist with their trays, in the order of the wishlist. */
    fun trays(): Map<Uuid, Int> = ItemTable.select(ItemTable.id, ItemTable.tray)
        .where { ItemTable.isOwn() and ItemTable.tray.isNotNull() }
        .orderBy(ItemTable.position)
        .associate { it[ItemTable.id] to checkNotNull(it[ItemTable.tray]) }

    /** @param trays items that are on the wishlist */
    fun setTrays(trays: Map<Uuid, Int>) {
        if (trays.isEmpty()) return
        transaction.exec(
            "UPDATE item SET tray = target.tray FROM unnest(?::uuid[], ?::integer[]) AS target (id, tray) " +
                "WHERE item.id = target.id AND item.tray IS DISTINCT FROM target.tray",
            args = listOf(
                ArrayColumnType<Uuid, List<Uuid>>(UuidColumnType()) to trays.keys.toList(),
                ArrayColumnType<Int, List<Int>>(IntegerColumnType()) to trays.values.toList(),
            ),
        )
    }

    // Experiences.

    fun itemWithExperience(experienceId: String): Pair<Item, Experience> {
        val id = parseId(experienceId)
        val itemId = id?.let { ExperienceTable.select(ExperienceTable.itemId).where { ExperienceTable.id eq it }.singleOrNull() }
        val item = itemId?.let { items(listOf(it[ExperienceTable.itemId])).singleOrNull() }
            ?: experienceNotFound()
        return item to item.experiences.single { it.id == id }
    }

    /** @param sequence the place among the experiences with the same date, or `null` for the first one */
    fun insertExperience(item: Item, experience: Experience, sequence: Long? = null) {
        ExperienceTable.insert {
            it[id] = experience.id
            it[itemId] = item.id
            it[kind] = item.kind
            it[season] = experience.season
            it.setExperience(experience.values)
            if (sequence != null) it[ExperienceTable.sequence] = sequence
        }
    }

    private fun sequenceOf(experienceId: Uuid): Long =
        ExperienceTable.select(ExperienceTable.sequence).where { ExperienceTable.id eq experienceId }.single()[ExperienceTable.sequence]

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

    fun insertLine(item: Item, experience: Experience) = insertLine(item, CrossedOutKind.EXPERIENCE, experience.season) {
        val values = experience.values
        it[date] = values.date
        it[ratingQuarters] = values.ratingQuarters?.toShort()
        it[text] = values.review
        it[venue] = values.venue
        it[extent] = values.extent
        it[minutes] = values.minutes
        it[experienceSequence] = sequenceOf(experience.id)
    }

    fun insertLine(item: Item, season: Int?, opinion: Opinion) = insertLine(item, CrossedOutKind.OPINION, season) {
        it[ratingQuarters] = opinion.ratingQuarters?.toShort()
        it[text] = opinion.review
    }

    fun insertLine(item: Item, season: Int?, privateNotes: String) = insertLine(item, CrossedOutKind.NOTES, season) { it[text] = privateNotes }

    private fun insertLine(item: Item, kind: CrossedOutKind, season: Int?, content: CrossedOutLineTable.(UpdateBuilder<*>) -> Unit) {
        CrossedOutLineTable.insert {
            it[id] = Uuid.random()
            it[itemId] = item.id
            it[itemKind] = item.kind
            it[CrossedOutLineTable.kind] = kind
            it[CrossedOutLineTable.season] = season
            content(it)
        }
    }

    fun deleteLine(id: Uuid) {
        CrossedOutLineTable.deleteWhere { CrossedOutLineTable.id eq id }
    }

    /** The old sequence of a crossed-out experience. `null` when the card still has the experience: then the line is an older text of it. */
    fun freeSequenceOf(lineId: Uuid): Long? {
        val line = CrossedOutLineTable.select(CrossedOutLineTable.itemId, CrossedOutLineTable.experienceSequence)
            .where { CrossedOutLineTable.id eq lineId }.single()
        val sequence = line[CrossedOutLineTable.experienceSequence] ?: return null
        val isTaken = ExperienceTable.select(ExperienceTable.id)
            .where { (ExperienceTable.itemId eq line[CrossedOutLineTable.itemId]) and (ExperienceTable.sequence eq sequence) }
            .count() > 0
        return sequence.takeUnless { isTaken }
    }

    // Shelves.

    fun shelf(id: String): Uuid = ShelfTable.ownId(id) { shelfNotFound() }

    /** An entity of the account in another wing is missing too. */
    private fun WingTable.ownId(text: String, onMissing: () -> Nothing): Uuid {
        val id = parseId(text) ?: onMissing()
        return if (wingOf(this@AccountLibrary.accountId, id) == this@AccountLibrary.wing) id else onMissing()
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
        CustomStatusTable.ownId(id) { statusNotFound() }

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
        val trays = if (Place.Cart in places) trays() else null
        return LibraryChange(
            wing = wing,
            revision = 0,
            items = items,
            shelves = shelves,
            cart = trays?.keys?.toList(),
            cartTrays = trays?.values?.toList(),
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

internal fun experienceNotFound(): Nothing = notFound("This read doesn't exist.")

internal fun lineNotFound(): Nothing = notFound("This crossed-out line doesn't exist.")

internal fun shelfNotFound(): Nothing = notFound("This shelf doesn't exist.")

internal fun statusNotFound(): Nothing = notFound("This status doesn't exist.")

internal val Place.shelfId: Uuid? get() = (this as? Place.OnShelf)?.shelfId

internal fun UpdateBuilder<*>.setStatus(status: ItemStatus?) {
    this[ItemTable.builtInStatus] = (status as? ItemStatus.BuiltIn)?.status
    this[ItemTable.customStatusId] = (status as? ItemStatus.Custom)?.let { Uuid.parse(it.id) }
}

private fun ResultRow.toItem(experiences: List<Experience>, privateNotes: String?) = Item(
    id = this[ItemTable.id],
    kind = this[ItemTable.kind],
    recordId = this[ItemTable.recordId],
    place = if (this[ItemTable.crated]) Place.Crate else this[ItemTable.shelfId]?.let(Place::OnShelf) ?: Place.Cart,
    status = this[ItemTable.builtInStatus]?.let(ItemStatus::BuiltIn)
        ?: this[ItemTable.customStatusId]?.let { ItemStatus.Custom(it.toString()) },
    format = this[ItemTable.format],
    experiences = experiences,
    addedAt = this[ItemTable.addedAt].toKotlin(),
    hidden = this[ItemTable.hidden],
    opinion = opinionOf(this[ItemTable.opinionRatingQuarters]?.toInt(), this[ItemTable.opinionReview]),
    privateNotes = privateNotes,
    cratedFrom = this[ItemTable.cratedFromPosition]?.let { index -> oldPlace()?.let { OldPlace(it, index) } },
    stackId = this[ItemTable.stackId],
    faceOut = this[ItemTable.faceOut],
    edition = ItemTable.edition.copyOf(this),
    totalMinutes = getOrNull(ItemTable.totalMinutes),
    coverCrops = toCoverCrops(),
    tray = this[ItemTable.tray],
)

private fun UpdateBuilder<*>.setGameCopy(columns: GameCopyColumns, copy: GameCopy?) {
    this[columns.platform] = copy?.edition?.platform
    this[columns.case] = copy?.edition?.case
    this[columns.store] = copy?.store
    this[columns.ownName] = copy?.edition?.ownPlatform?.name
    this[columns.ownCode] = copy?.edition?.ownPlatform?.code
}

internal fun CoverCrop.toSql(): List<Short> = listOf(left.toShort(), top.toShort(), height.toShort())

internal fun FrontCrop.toSql(): List<Short> = listOf(middleX.toShort(), middleY.toShort(), size.toShort())

/** Only an item from the cart has no status, so a status without a shelf means that the shelf is gone. */
private fun ResultRow.oldPlace(): Place? {
    val hasStatus = this[ItemTable.builtInStatus] != null || this[ItemTable.customStatusId] != null
    return this[ItemTable.cratedFromShelfId]?.let(Place::OnShelf) ?: Place.Cart.takeUnless { hasStatus }
}

/** Returns `null` without a value. */
internal fun opinionOf(ratingQuarters: Int?, review: String?): Opinion? =
    if (ratingQuarters == null && review == null) null else Opinion(ratingQuarters, review)

private fun ResultRow.toExperience(): Experience {
    val ofBook = ExperienceValues(this[ExperienceTable.date], this[ExperienceTable.ratingQuarters]?.toInt(), this[ExperienceTable.review])
    if (!hasValue(ExperienceTable.season)) return Experience(this[ExperienceTable.id], season = null, ofBook)
    val values = ofBook.copy(venue = this[ExperienceTable.venue], extent = this[ExperienceTable.extent], minutes = this[ExperienceTable.minutes])
    return Experience(this[ExperienceTable.id], this[ExperienceTable.season], values)
}

internal fun UpdateBuilder<*>.setExperience(values: ExperienceValues) {
    this[ExperienceTable.date] = values.date
    this[ExperienceTable.ratingQuarters] = values.ratingQuarters?.toShort()
    this[ExperienceTable.review] = values.review
    this[ExperienceTable.venue] = values.venue
    this[ExperienceTable.extent] = values.extent
    this[ExperienceTable.minutes] = values.minutes
}

/** @param experiences the experiences of the same item */
private fun ResultRow.toCrossedOutLine(experiences: List<ResultRow>) = CrossedOutLine(
    id = this[CrossedOutLineTable.id],
    kind = this[CrossedOutLineTable.kind],
    season = getOrNull(CrossedOutLineTable.season),
    date = this[CrossedOutLineTable.date],
    ratingQuarters = this[CrossedOutLineTable.ratingQuarters]?.toInt(),
    text = this[CrossedOutLineTable.text],
    venue = getOrNull(CrossedOutLineTable.venue),
    extent = getOrNull(CrossedOutLineTable.extent),
    minutes = getOrNull(CrossedOutLineTable.minutes),
    experiencesAbove = this[CrossedOutLineTable.experienceSequence]?.let { sequence ->
        experiences.count { it.getOrNull(ExperienceTable.season) == getOrNull(CrossedOutLineTable.season) && it.isAbove(this[CrossedOutLineTable.date], sequence) }
    } ?: 0,
)

/** The order of [ExperienceTable.newestFirst]. An experience is above an older text of itself. */
private fun ResultRow.isAbove(date: String?, sequence: Long): Boolean {
    val order = compareValues(this[ExperienceTable.date], date)
    return if (order == 0) this[ExperienceTable.sequence] >= sequence else order > 0
}
