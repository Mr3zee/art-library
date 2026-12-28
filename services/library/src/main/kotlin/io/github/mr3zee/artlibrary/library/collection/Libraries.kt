package io.github.mr3zee.artlibrary.library.collection

import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.Copies
import io.github.mr3zee.artlibrary.domain.CoverCrops
import io.github.mr3zee.artlibrary.domain.GameCopy
import io.github.mr3zee.artlibrary.domain.ItemFact
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.afterNewExperience
import io.github.mr3zee.artlibrary.domain.builtInStatusesOf
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.suit
import io.github.mr3zee.artlibrary.domain.validateCopies
import io.github.mr3zee.artlibrary.domain.validateCoverCrops
import io.github.mr3zee.artlibrary.domain.validateCustomStatusName
import io.github.mr3zee.artlibrary.domain.validateEpisodesSeen
import io.github.mr3zee.artlibrary.domain.validateGameCopy
import io.github.mr3zee.artlibrary.domain.validateIndex
import io.github.mr3zee.artlibrary.domain.validatePlayMinutes
import io.github.mr3zee.artlibrary.domain.validatePrivateNotes
import io.github.mr3zee.artlibrary.domain.validateReview
import io.github.mr3zee.artlibrary.domain.validateSeasonNumber
import io.github.mr3zee.artlibrary.domain.validateShelfName
import io.github.mr3zee.artlibrary.domain.wingOf
import io.github.mr3zee.artlibrary.library.AccountTable
import io.github.mr3zee.artlibrary.library.CrossedOutLineTable
import io.github.mr3zee.artlibrary.library.CustomStatusTable
import io.github.mr3zee.artlibrary.library.CutStatusTable
import io.github.mr3zee.artlibrary.library.ErrorKind
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.OldShelfTable
import io.github.mr3zee.artlibrary.library.ExperienceTable
import io.github.mr3zee.artlibrary.library.ShelfTable
import io.github.mr3zee.artlibrary.library.WingTable
import io.github.mr3zee.artlibrary.library.accountNotFound
import io.github.mr3zee.artlibrary.library.fail
import io.github.mr3zee.artlibrary.library.findAccount
import io.github.mr3zee.artlibrary.library.invalid
import io.github.mr3zee.artlibrary.library.lockAccount
import io.github.mr3zee.artlibrary.library.nowInMicros
import io.github.mr3zee.artlibrary.library.orInvalid
import io.github.mr3zee.artlibrary.library.parseId
import io.github.mr3zee.artlibrary.library.snapshot
import kotlin.time.Clock
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.anyFrom
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.update

/**
 * The wings, and in each wing the items, experiences, shelves, the cart, and custom statuses. `library.proto` has the rules of each function.
 * `Deliveries.kt` has the functions for the deliveries.
 *
 * Each function first checks the values. Then it starts the transaction, which checks the IDs and the
 * state, in this order.
 *
 * @param instanceWings the wings that this instance has
 */
class Libraries(
    private val database: ServiceDatabase,
    internal val clock: Clock,
    internal val maxCrateItems: Int = LibraryLimits.MAX_CRATE_ITEMS,
    private val maxCrossedOutLines: Int = LibraryLimits.MAX_CROSSED_OUT_LINES,
    internal val maxDeliveryLines: Int = LibraryLimits.MAX_DELIVERY_LINES,
    private val instanceWings: Set<Wing>,
) {
    // Wings.

    suspend fun wings(accountId: String): WingsOfAccount = database.snapshot {
        val wings = AccountWings(parseId(accountId) ?: accountNotFound(), instanceWings).withOpenable()
        // An account without a wing is new, or it doesn't exist.
        if (wings.opened.isEmpty()) findAccount(accountId) ?: accountNotFound()
        wings
    }

    suspend fun openWing(accountId: String, wing: Wing): WingsOfAccount = changeWings(accountId) { open(wing) }

    suspend fun reorderWings(accountId: String, wings: List<Wing>): WingsOfAccount = changeWings(accountId) { reorder(wings) }

    private suspend fun changeWings(accountId: String, block: AccountWings.() -> Unit): WingsOfAccount = database.write {
        val wings = AccountWings(lockAccount(parseId(accountId))[AccountTable.id], instanceWings)
        wings.block()
        wings.withOpenable()
    }

    suspend fun get(accountId: String, wing: Wing): Library = database.snapshot {
        val id = parseId(accountId) ?: accountNotFound()
        val state = AccountWings(id, instanceWings).all().find { it.wing == wing }
        if (state == null) {
            findAccount(accountId) ?: accountNotFound()
            wingNotOpen()
        }
        AccountLibrary(this, id, wing).load(state.revision)
    }

    // Items.

    /** @param edition only for a game: the edition whose case is on the shelf */
    suspend fun addItem(accountId: String, kind: ItemKind, recordId: String, target: Target, edition: GameCopy? = null): Created {
        target.check()
        val checkedEdition = edition?.let { validateGameCopy(it).orInvalid() }
        if (edition != null && !ItemFact.EDITION.isOf(kind)) invalid("Only a game has an edition.")
        val record = parseId(recordId) ?: invalid("The record ID isn't valid.")
        val itemId = Uuid.random()
        return Created(itemId, change(accountId, inWing(wingOf(kind))) {
            val place = place(target.place)
            itemWithRecord(kind, record)?.let { own ->
                fail(ErrorKind.ALREADY_EXISTS, "You have this book already.", Refusal(RefusalReason.ITEM_IN_CRATE.takeIf { own.place == Place.Crate }))
            }
            val status = statusAt(place, before = null)
            val order = itemIds(place).inserted(itemId, target.index)
            val pose = poseAt(target.pose, order, itemId, before = StoredPose(stackId = null, faceOut = false))
            val trays = if (place == Place.Cart) traysAt(target.tray, order, itemId) else emptyMap()
            val item = Item(
                id = itemId,
                kind = kind,
                recordId = record,
                place = place,
                status = status,
                format = null,
                experiences = emptyList(),
                addedAt = clock.nowInMicros(),
                hidden = false,
                stackId = pose.stackId,
                faceOut = pose.faceOut,
                edition = checkedEdition,
                tray = trays[itemId],
            )
            insertItem(item, order.indexOf(itemId))
            setItemOrder(order)
            setTrays(trays)
            forgetHandOrder(place)
            deliveries.deleteWaiting(kind, record)
            changeOf(place, items = listOf(item))
        })
    }

    suspend fun moveItem(accountId: String, itemId: String, target: Target): LibraryChange {
        target.check()
        return change(accountId, ofItem(itemId)) {
            val item = item(itemId)
            val place = place(target.place)
            if (place == Place.Cart) item.checkCanBeWish()
            val status = statusAt(place, item.status)
            val before = itemIds(place)
            val order = (before - item.id).inserted(item.id, target.index)
            val pose = poseAt(target.pose, order, item.id, before = StoredPose(item.stackId, item.faceOut))
            val trays = if (place == Place.Cart) traysAt(target.tray, order, item.id) else emptyMap()
            if (order != before) {
                forgetOldShelvesOf(item.id)
                forgetHandOrder(item.place, place)
            }
            if (status != item.status) forgetCutStatusOf(item.id)
            updateItem(item.id) {
                it[shelfId] = place.shelfId
                it[position] = order.indexOf(item.id)
                it.setStatus(status)
                it[crated] = false
                it[cratedFromShelfId] = null
                it[cratedFromPosition] = null
                it[stackId] = pose.stackId
                it[faceOut] = pose.faceOut
                it[tray] = trays[item.id]
            }
            setItemOrder(order)
            setTrays(trays)
            if (item.place != place) setItemOrder(itemIds(item.place))
            val moved = item.copy(place = place, status = status, cratedFrom = null, stackId = pose.stackId, faceOut = pose.faceOut, tray = trays[item.id])
            changeOf(item.place, place, items = listOf(moved))
        }
    }

    /** How an item is stored: it stands without the two values. An item in a stack is never face-out (P-158). */
    private class StoredPose(val stackId: Uuid?, val faceOut: Boolean)

    /**
     * How an item stands or lies at its new place in [order] (P-140, P-158).
     *
     * @param before the pose at the old place. Without a [pose], the item keeps it, also away from the other items of the stack.
     */
    private fun AccountLibrary.poseAt(pose: Pose?, order: List<Uuid>, itemId: Uuid, before: StoredPose): StoredPose = when (pose) {
        null -> before
        Pose.Standing -> StoredPose(stackId = null, faceOut = false)
        Pose.FaceOut -> StoredPose(stackId = null, faceOut = true)
        Pose.NewStack -> StoredPose(stackId = Uuid.random(), faceOut = false)
        is Pose.InStackOf -> {
            val index = order.indexOf(itemId)
            val neighbors = listOfNotNull(order.getOrNull(index - 1), order.getOrNull(index + 1))
            val stack = parseId(pose.itemId)?.takeIf { it in neighbors }?.let(::stackOf)
                ?: fail(ErrorKind.CHANGED_ELSEWHERE, "The books on the shelf changed. Try again.")
            StoredPose(stack, faceOut = false)
        }
    }

    /**
     * The trays of all items of the wishlist after one item comes to its place in [order] (P-235). An item keeps its tray, except for the items that
     * the request names: they must be the last ones of the tray, so an ID from another place or of another account changes nothing.
     *
     * @param tray `null` when the item goes to the tray of the item before it, or of the item after it at the start of the wishlist
     */
    internal fun AccountLibrary.traysAt(tray: TargetTray?, order: List<Uuid>, itemId: Uuid): Map<Uuid, Int> {
        val before = trays()
        val others = before - itemId
        if (tray == null) {
            val index = order.indexOf(itemId)
            val beside = order.getOrNull(index - 1) ?: order.getOrNull(index + 1)
            return others + (itemId to (beside?.let(others::getValue) ?: 0))
        }
        val opened = others.mapValues { (_, number) -> if (tray.opened != null && number >= tray.opened) number + 1 else number }
        val crossing = tray.crossingItemIds.map(::parseId)
        val onTray = order.filter { opened[it] == tray.number }
        if (onTray.takeLast(crossing.size) != crossing) wishlistChanged()
        val last = maxOf(opened.values.maxOrNull() ?: -1, before[itemId] ?: -1)
        if (tray.number > last + 1) wishlistChanged()

        val trays = opened + crossing.filterNotNull().associateWith { tray.number + 1 } + (itemId to tray.number)
        val numbers = order.map(trays::getValue)
        if (numbers != numbers.sorted()) wishlistChanged()
        return trays
    }

    /** @param expectedCrateIds the items that the client counted for the space in the crate */
    suspend fun putInCrate(accountId: String, itemId: String, expectedCrateIds: List<String>): LibraryChange = change(accountId, ofItem(itemId)) {
        val item = item(itemId)
        val crate = itemIds(Place.Crate)
        if (item.place == Place.Crate || crate.toSet() != expectedCrateIds.map(::parseId).toSet()) crateChanged()
        checkSpaceInCrate(crate.size + 1)
        val oldIndex = itemIds(item.place).indexOf(item.id)
        forgetOldShelvesOf(item.id)
        forgetHandOrder(item.place)
        updateItem(item.id) {
            it[shelfId] = null
            it[position] = crate.size
            it[tray] = null
            it[crated] = true
            it[cratedFromShelfId] = item.place.shelfId
            it[cratedFromPosition] = oldIndex
        }
        setItemOrder(itemIds(item.place))
        changeOf(item.place, Place.Crate).copy(removedItemIds = listOf(item.id))
    }

    /** @param size the number of items after the call */
    internal fun checkSpaceInCrate(size: Int) {
        if (size > maxCrateItems) {
            fail(ErrorKind.LIMIT_REACHED, "The crate is full: it has space for $maxCrateItems books. Empty it, or take a book out.", Refusal(max = maxCrateItems))
        }
    }

    suspend fun emptyCrate(accountId: String, itemIds: List<String>): LibraryChange {
        if (itemIds.isEmpty()) invalid("Select the books that leave the crate.")
        // The books left the view of the friends when they went into the crate, and that step raised the sharing counter. A friend must not learn when
        // the owner deletes them for good, so this step doesn't raise it (T-092, T-104).
        return change(accountId, ofCrate(itemIds), isOnlyForOwner = true) {
            val crate = itemIds(Place.Crate)
            val fallen = itemIds.mapTo(mutableSetOf()) { id -> parseId(id)?.takeIf { it in crate } ?: crateChanged() }
            for (item in fallen) {
                forgetOldShelvesOf(item)
                forgetCutStatusOf(item)
            }
            ItemTable.deleteWhere { id eq anyFrom(fallen.toList()) }
            setItemOrder(crate - fallen)
            changeOf(Place.Crate)
        }
    }

    /** Each item that has more than its place goes through the crate, so that one step never deletes a text of the user (P-116). */
    suspend fun removeItem(accountId: String, itemId: String): LibraryChange = change(accountId, ofItem(itemId)) {
        val item = item(itemId)
        item.checkUntouched()
        ItemTable.deleteWhere { id eq item.id }
        setItemOrder(itemIds(item.place))
        changeOf(item.place).copy(removedItemIds = listOf(item.id))
    }

    suspend fun setStatus(accountId: String, itemId: String, status: ItemStatus): LibraryChange = change(accountId, ofItem(itemId)) {
        val item = item(itemId)
        val newStatus = when (status) {
            is ItemStatus.BuiltIn -> status
            is ItemStatus.Custom -> ItemStatus.Custom(customStatus(status.id).toString())
        }
        item.checkOnShelf()
        if (newStatus is ItemStatus.BuiltIn && newStatus.status !in builtInStatusesOf(item.kind)) {
            fail(ErrorKind.WRONG_STATE, "A ${item.kind.word} doesn't have this status.", wrongKind(item.kind))
        }
        forgetCutStatusOf(item.id)
        updateItem(item.id) { it.setStatus(newStatus) }
        changeOf(items = listOf(item.copy(status = newStatus)))
    }

    suspend fun setFormat(accountId: String, itemId: String, format: BookFormat?): LibraryChange = change(accountId, ofItem(itemId)) {
        val item = item(itemId)
        item.checkNotInCrate()
        if (item.kind != ItemKind.BOOK) fail(ErrorKind.WRONG_STATE, "Only a book has a format.", wrongKind(item.kind))
        updateItem(item.id) { it[ItemTable.format] = format }
        changeOf(items = listOf(item.copy(format = format)))
    }

    /**
     * Without a value, it crosses the opinion out.
     *
     * @param season `null` for the complete work
     * @param shown the opinion that the user saw. Another stored opinion stays as a crossed-out line.
     */
    suspend fun setOpinion(accountId: String, itemId: String, season: Int?, values: OpinionValues, shown: Opinion?): LibraryChange {
        checkSeason(season)
        val opinion = values.checked()
        return change(accountId, ofItem(itemId)) {
            val item = item(itemId)
            item.checkOnShelf()
            item.checkHasSeason(season)
            item.opinionOf(season)?.let { if (isKept(it, opinion, shown)) crossOut(item, season) { insertLine(item, season, it) } }
            setOpinion(item, season, opinion)
            changeOf(items = items(listOf(item.id)))
        }
    }

    /**
     * @param season `null` for the notes of the item
     * @param text `null` or a blank text crosses the notes out
     * @param shown the notes that the user saw. Another stored text stays as a crossed-out line.
     */
    suspend fun setPrivateNotes(accountId: String, itemId: String, season: Int?, text: String?, shown: String?): LibraryChange {
        checkSeason(season)
        val notes = validatePrivateNotes(text).orInvalid().ifEmpty { null }
        return change(accountId, ofItem(itemId), isOnlyForOwner = true) {
            val item = item(itemId)
            item.checkNotInCrate()
            item.checkHasSeason(season)
            item.privateNotesOf(season)?.let { if (isKept(it, notes, shown)) crossOut(item, season) { insertLine(item, season, it) } }
            setPrivateNotes(item, season, notes)
            changeOf(items = items(listOf(item.id)))
        }
    }

    suspend fun setHidden(accountId: String, itemId: String, hidden: Boolean): LibraryChange = change(accountId, ofItem(itemId)) {
        val item = item(itemId)
        item.checkNotInCrate()
        updateItem(item.id) { it[ItemTable.hidden] = hidden }
        changeOf(items = listOf(item.copy(hidden = hidden)))
    }

    /** Replaces all parts of the cover. `null` deletes them. */
    suspend fun setCoverCrops(accountId: String, itemId: String, crops: CoverCrops?): LibraryChange {
        crops?.let { validateCoverCrops(it).orInvalid() }
        return change(accountId, ofItem(itemId)) {
            val item = item(itemId)
            item.checkNotInCrate()
            item.checkHas(ItemFact.POSTER_CROP, crops?.poster)
            item.checkHas(ItemFact.FRONT_CROP, crops?.front)
            updateItem(item.id) {
                it[cropsCoverKey] = crops?.coverKey
                it[standingCrop] = crops?.standing?.toSql()
                it[lyingCrop] = crops?.lying?.toSql()
                it[posterCrop] = crops?.poster?.toSql()
                it[frontCrop] = crops?.front?.toSql()
            }
            changeOf(items = listOf(item.copy(coverCrops = crops)))
        }
    }

    // Copies, episodes, and hours. For these, `shown` is the value that the user saw. No crossed-out line keeps an old value, so a value that another
    // device wrote stops the call.

    /** Replaces the edition on the shelf and the other copies in one step, so that they can change places (P-162). */
    suspend fun setCopies(accountId: String, itemId: String, copies: Copies, shown: Copies): LibraryChange {
        val checked = validateCopies(copies).orInvalid()
        return change(accountId, ofItem(itemId)) {
            val item = item(itemId)
            item.checkNotInCrate()
            if (!checked.suit(item.kind)) fail(ErrorKind.WRONG_STATE, "A ${item.kind.word} doesn't have such a copy.", wrongKind(item.kind))
            checkSeen(Copies(item.edition, item.holdings), checked, shown)
            setCopies(item, checked)
            changeOf(items = listOf(item.copy(edition = checked.edition, holdings = checked.holdings)))
        }
    }

    /** The status stays, also with the last episode: the user says when the season is finished. */
    suspend fun setEpisodesSeen(accountId: String, itemId: String, season: Int, episodes: Int, shown: Int): LibraryChange {
        checkSeason(season)
        validateEpisodesSeen(episodes).orInvalid()
        return change(accountId, ofItem(itemId)) {
            val item = item(itemId)
            item.checkOnShelf()
            item.checkHasSeason(season)
            checkSeen(item.episodesSeen(season), episodes, shown)
            setEpisodesSeen(item, season, episodes)
            changeOf(items = items(listOf(item.id)))
        }
    }

    /** @param minutes `null`: the total of the game is the sum of its plays again */
    suspend fun setTotalMinutes(accountId: String, itemId: String, minutes: Int?, shown: Int?): LibraryChange {
        minutes?.let { validatePlayMinutes(it).orInvalid() }
        return change(accountId, ofItem(itemId)) {
            val item = item(itemId)
            item.checkOnShelf()
            item.checkHas(ItemFact.MINUTES, minutes)
            checkSeen(item.totalMinutes, minutes, shown)
            updateItem(item.id) { it[totalMinutes] = minutes }
            changeOf(items = listOf(item.copy(totalMinutes = minutes)))
        }
    }

    private fun <T> checkSeen(stored: T, new: T, shown: T) {
        if (stored != new && stored != shown) fail(ErrorKind.CHANGED_ELSEWHERE, "This changed on another device. Look at it before you try again.")
    }

    // Experiences.

    /**
     * @param season `null` for the complete work. Only that one changes the status.
     * @param ended the opinion that becomes this experience, or `null` when the opinion stays
     */
    suspend fun addExperience(accountId: String, itemId: String, season: Int?, values: ExperienceValues, ended: EndedOpinion? = null): Created {
        checkSeason(season)
        val checked = values.checked()
        val experienceId = Uuid.random()
        return Created(experienceId, change(accountId, ofItem(itemId)) {
            val item = item(itemId)
            item.checkOnShelf()
            item.checkHasSeason(season)
            item.checkHas(checked)
            if (ended != null) endOpinion(item, season, ended)
            insertExperience(item, Experience(experienceId, season, checked))
            val status = if (season == null) item.status?.afterNewExperience() else item.status
            if (status != item.status) forgetCutStatusOf(item.id)
            updateItem(item.id) { it.setStatus(status) }
            changeOf(items = items(listOf(item.id)))
        })
    }

    /** Only an opinion that the user never saw stays as a crossed-out line. The values of the other one are in the new experience. */
    private fun AccountLibrary.endOpinion(item: Item, season: Int?, ended: EndedOpinion) {
        val opinion = item.opinionOf(season) ?: return
        if (opinion != ended.shown) crossOut(item, season) { insertLine(item, season, opinion) }
        setOpinion(item, season, null)
    }

    /** @param shown the values that the user saw. Other stored values stay as a crossed-out line. */
    suspend fun updateExperience(accountId: String, experienceId: String, values: ExperienceValues, shown: ExperienceValues): LibraryChange {
        val checked = values.checked()
        return change(accountId, ofExperience(experienceId)) {
            val (item, experience) = itemWithExperience(experienceId)
            item.checkNotInCrate()
            item.checkHas(checked)
            if (isKept(experience.values, checked, shown)) crossOut(item, experience.season) { insertLine(item, experience) }
            ExperienceTable.update({ ExperienceTable.id eq experience.id }) { it.setExperience(checked) }
            changeOf(items = items(listOf(item.id)))
        }
    }

    suspend fun crossOutExperience(accountId: String, experienceId: String): LibraryChange = change(accountId, ofExperience(experienceId)) {
        val (item, experience) = itemWithExperience(experienceId)
        item.checkNotInCrate()
        crossOut(item, experience.season) { insertLine(item, experience) }
        ExperienceTable.deleteWhere { id eq experience.id }
        changeOf(items = items(listOf(item.id)))
    }

    // Crossed-out lines (P-125). For a friend, a crossed-out line is a deleted line.

    /** Writes a crossed-out line again. An opinion or a text of the notes that is there now takes its place among the crossed-out lines. */
    suspend fun restoreLine(accountId: String, lineId: String): LibraryChange =
        change(accountId, ofLine(lineId), isOnlyForOwner = { itemWithLine(lineId).second.kind == CrossedOutKind.NOTES }) {
            val (item, line) = itemWithLine(lineId)
            if (line.kind == CrossedOutKind.NOTES) item.checkNotInCrate() else item.checkOnShelf()
            val sequence = freeSequenceOf(line.id)
            deleteLine(line.id)
            when (line.kind) {
                CrossedOutKind.EXPERIENCE -> {
                    val values = ExperienceValues(line.date, line.ratingQuarters, line.text, line.venue, line.extent, line.minutes)
                    insertExperience(item, Experience(Uuid.random(), line.season, values), sequence)
                }
                CrossedOutKind.OPINION -> {
                    item.opinionOf(line.season)?.let { insertLine(item, line.season, it) }
                    setOpinion(item, line.season, opinionOf(line.ratingQuarters, line.text))
                }
                CrossedOutKind.NOTES -> {
                    item.privateNotesOf(line.season)?.let { insertLine(item, line.season, it) }
                    setPrivateNotes(item, line.season, line.text)
                }
            }
            changeOf(items = items(listOf(item.id)))
        }

    /**
     * Deletes a crossed-out line for good. The line left the view of the friends when the user crossed it out, and that step raised the sharing
     * counter. A friend must not learn when the owner rubs it out, so this step doesn't raise it (T-092, T-104).
     */
    suspend fun rubOutLine(accountId: String, lineId: String): LibraryChange = change(accountId, ofLine(lineId), isOnlyForOwner = true) {
        val (item, line) = itemWithLine(lineId)
        item.checkNotInCrate()
        deleteLine(line.id)
        changeOf(items = items(listOf(item.id)))
    }

    /**
     * Runs [insert] when the card has space for one more crossed-out line. Without space, the complete call fails, so no text is lost.
     *
     * @param season each season has its own card. `null` for the card of the complete work.
     */
    private fun crossOut(item: Item, season: Int?, insert: () -> Unit) {
        if (item.crossedOut.count { it.season == season } >= maxCrossedOutLines) {
            fail(ErrorKind.LIMIT_REACHED, "This card has $maxCrossedOutLines crossed-out lines. Rub one of them out first.", Refusal(max = maxCrossedOutLines))
        }
        insert()
    }

    // Shelves.

    suspend fun createShelf(accountId: String, wing: Wing, name: String, index: Int): Created {
        checkIndex(index)
        val shelfName = validateShelfName(name).orInvalid()
        val shelfId = Uuid.random()
        return Created(shelfId, change(accountId, inWing(wing)) {
            val order = shelfIds().inserted(shelfId, index)
            insertShelf(shelfId, shelfName, order.indexOf(shelfId))
            setShelfOrder(order)
            changeOf(Place.OnShelf(shelfId)).copy(shelfOrder = order)
        })
    }

    suspend fun renameShelf(accountId: String, shelfId: String, name: String): LibraryChange {
        val newName = validateShelfName(name).orInvalid()
        return change(accountId, ofShelf(shelfId)) {
            val shelf = shelf(shelfId)
            ShelfTable.update({ ShelfTable.id eq shelf }) { it[ShelfTable.name] = newName }
            changeOf(Place.OnShelf(shelf))
        }
    }

    suspend fun moveShelf(accountId: String, shelfId: String, index: Int): LibraryChange {
        checkIndex(index)
        return change(accountId, ofShelf(shelfId)) {
            val shelf = shelf(shelfId)
            val order = (shelfIds() - shelf).inserted(shelf, index)
            setShelfOrder(order)
            changeOf().copy(shelfOrder = order)
        }
    }

    suspend fun reorderShelf(accountId: String, shelfId: String, itemIds: List<String>): LibraryChange =
        change(accountId, ofShelf(shelfId)) {
            val place = Place.OnShelf(shelf(shelfId))
            val order = itemIds.map(::parseId)
            // The size also finds an ID that is in the request twice.
            val current = itemIds(place)
            if (order.size != current.size || order.toSet() != current.toSet()) {
                fail(ErrorKind.WRONG_STATE, "The books on the shelf changed. Try again.")
            }
            val newOrder = order.filterNotNull()
            val hand = handOrders()[place.shelfId].orEmpty().ifEmpty { current }
            setItemOrder(newOrder)
            if (newOrder == hand) forgetHandOrder(place) else setHandOrder(hand)
            changeOf(place)
        }

    suspend fun restoreShelfOrder(accountId: String, shelfId: String): LibraryChange = change(accountId, ofShelf(shelfId)) {
        val place = Place.OnShelf(shelf(shelfId))
        val hand = handOrders()[place.shelfId].orEmpty().ifEmpty { fail(ErrorKind.WRONG_STATE, "The books on the shelf changed. Try again.") }
        setItemOrder(hand)
        forgetHandOrder(place)
        changeOf(place)
    }

    /** @param expectedOldShelfIds the labels on the ring that the user saw */
    suspend fun deleteShelf(
        accountId: String,
        shelfId: String,
        moveItemsToShelfId: String?,
        expectedOldShelfIds: List<String>,
    ): LibraryChange {
        val targetId = optionalText(moveItemsToShelfId)
        if (targetId.equals(shelfId, ignoreCase = true)) invalid("The books can't move to the shelf that you delete.")
        return change(accountId, ofShelf(shelfId)) {
            val shelf = shelf(shelfId)
            val target = targetId?.let { Place.OnShelf(shelf(it)) }
            val before = shelfIds()
            val order = before - shelf
            if (order.isEmpty()) fail(ErrorKind.WRONG_STATE, "The bookcase needs at least one shelf.", RefusalReason.LAST_SHELF)
            val moved = itemIds(Place.OnShelf(shelf))
            if (moved.isNotEmpty() && target == null) {
                fail(ErrorKind.WRONG_STATE, "The shelf has books. Select another shelf for them.", RefusalReason.SHELF_HAS_ITEMS)
            }

            val cratedItems = crate().filter { it.cratedFrom?.place == Place.OnShelf(shelf) }
            val change = if (target == null || moved.isEmpty()) changeOf() else {
                checkOldShelves(expectedOldShelfIds)
                if (oldShelves().size >= LibraryLimits.MAX_OLD_SHELVES) {
                    fail(ErrorKind.LIMIT_REACHED, "The ring has ${LibraryLimits.MAX_OLD_SHELVES} old labels. Throw one away first.", Refusal(max = LibraryLimits.MAX_OLD_SHELVES))
                }
                val books = moved.withIndex().associate { (index, item) -> item to index } +
                    cratedItems.associate { it.id to checkNotNull(it.cratedFrom).index }
                insertOldShelf(shelfName(shelf), before.indexOf(shelf), books)
                forgetHandOrder(target)
                val targetOrder = itemIds(target) + moved
                ItemTable.update({ ItemTable.shelfId eq shelf }) {
                    it[ItemTable.shelfId] = target.shelfId
                    it[handPosition] = null
                }
                setItemOrder(targetOrder)
                changeOf(target, items = items(moved))
            }
            if (cratedItems.isNotEmpty() && target != null) {
                ItemTable.update({ ItemTable.cratedFromShelfId eq shelf }) {
                    it[cratedFromShelfId] = target.shelfId
                    it[cratedFromPosition] = Int.MAX_VALUE
                }
            }
            // It also deletes the old place of the items in the crate that still have this shelf.
            ShelfTable.deleteWhere { id eq shelf }
            setShelfOrder(order)
            change.copy(shelfOrder = order, crate = if (cratedItems.isNotEmpty()) crate() else null)
        }
    }

    // Old shelves (P-126).

    /** @param index the place among the shelves, or `null` for the old place */
    suspend fun restoreShelf(accountId: String, oldShelfId: String, index: Int?, expectedOldShelfIds: List<String>): LibraryChange {
        index?.let(::checkIndex)
        return change(accountId, ofOldShelf(oldShelfId)) {
            val old = checkOldShelves(expectedOldShelfIds).withId(oldShelfId) { it.id } ?: oldShelvesChanged()
            val shelves = shelfIds().inserted(old.id, index ?: old.index)
            insertShelf(old.id, old.name, shelves.indexOf(old.id))
            setShelfOrder(shelves)

            val place = Place.OnShelf(old.id)
            val sources = items(old.itemIds).map { it.place }.distinct()
            forgetHandOrder(*sources.toTypedArray())
            ItemTable.update({ ItemTable.id eq anyFrom(old.itemIds) }) {
                it[shelfId] = old.id
                it[tray] = null
            }
            setItemOrder(old.itemIds)
            for (source in sources) setItemOrder(itemIds(source))

            // A book in the crate stays there, and its old place is this shelf again.
            val crated = cratedBooksOf(old.id)
            for ((item, position) in crated) updateItem(item) {
                it[cratedFromShelfId] = old.id
                it[cratedFromPosition] = position
            }
            deleteOldShelf(old.id, books = old.itemIds + crated.keys)
            changeOf(place, *sources.toTypedArray(), items = items(old.itemIds))
                .copy(shelfOrder = shelves, crate = if (crated.isEmpty()) null else crate())
        }
    }

    /** The books stay. No friend can see an old shelf, so this step doesn't raise the sharing counter (T-092). */
    suspend fun deleteOldShelf(accountId: String, oldShelfId: String, expectedOldShelfIds: List<String>): LibraryChange =
        change(accountId, ofOldShelf(oldShelfId), isOnlyForOwner = true) {
            val old = checkOldShelves(expectedOldShelfIds).withId(oldShelfId) { it.id } ?: oldShelvesChanged()
            deleteOldShelf(old.id)
            changeOf()
        }

    // Custom statuses.

    suspend fun createCustomStatus(accountId: String, wing: Wing, name: String, color: String): Created {
        val statusName = validateCustomStatusName(name).orInvalid()
        val statusColor = RgbColor.parse(color).orInvalid().toString()
        val statusId = Uuid.random()
        return Created(statusId, change(accountId, inWing(wing)) {
            checkStatusLimit()
            insertCustomStatus(statusId, statusName, statusColor)
            changeOf().copy(customStatuses = customStatuses())
        })
    }

    suspend fun updateCustomStatus(accountId: String, statusId: String, name: String, color: String): LibraryChange {
        val newName = validateCustomStatusName(name).orInvalid()
        val newColor = RgbColor.parse(color).orInvalid().toString()
        return change(accountId, ofStatus(statusId)) {
            val status = customStatus(statusId)
            CustomStatusTable.update({ CustomStatusTable.id eq status }) {
                it[CustomStatusTable.name] = newName
                it[CustomStatusTable.color] = newColor
            }
            changeOf().copy(customStatuses = customStatuses())
        }
    }

    /** @param expectedCutStatusIds the cut statuses that the user saw */
    suspend fun deleteCustomStatus(
        accountId: String,
        statusId: String,
        replacement: BuiltInStatus,
        expectedCutStatusIds: List<String>,
    ): LibraryChange =
        change(accountId, ofStatus(statusId)) {
            val status = customStatus(statusId)
            if (replacement !in builtInStatusesOf(wing)) fail(ErrorKind.WRONG_STATE, "Not each item of this room can have the new status.", RefusalReason.STATUS_NOT_IN_WING)
            if (checkCutStatuses(expectedCutStatusIds).size >= LibraryLimits.MAX_CUT_STATUSES) {
                fail(ErrorKind.LIMIT_REACHED, "You have ${LibraryLimits.MAX_CUT_STATUSES} cut ribbons. Throw one away first.", Refusal(max = LibraryLimits.MAX_CUT_STATUSES))
            }
            val itemIds = itemsWithStatus(status)
            insertCutStatus(status, itemIds)
            ItemTable.update({ ItemTable.id eq anyFrom(itemIds) }) { it.setStatus(ItemStatus.BuiltIn(replacement)) }
            CustomStatusTable.deleteWhere { id eq status }
            val (crated, items) = items(itemIds).partition { it.place == Place.Crate }
            changeOf(items = items).copy(customStatuses = customStatuses(), crate = if (crated.isEmpty()) null else crate())
        }

    // Cut statuses (P-126).

    suspend fun restoreCustomStatus(accountId: String, cutStatusId: String, expectedCutStatusIds: List<String>): LibraryChange =
        change(accountId, ofCutStatus(cutStatusId)) {
            val cut = checkCutStatuses(expectedCutStatusIds).withId(cutStatusId) { it.id } ?: cutStatusesChanged()
            checkStatusLimit()
            insertCustomStatus(cut.id)
            ItemTable.update({ ItemTable.id eq anyFrom(cut.itemIds) }) { it.setStatus(ItemStatus.Custom(cut.id.toString())) }
            deleteCutStatus(cut.id)
            val (crated, items) = items(cut.itemIds).partition { it.place == Place.Crate }
            changeOf(items = items).copy(customStatuses = customStatuses(), crate = if (crated.isEmpty()) null else crate())
        }

    /** The books keep their status. No friend can see a cut status, so this step doesn't raise the sharing counter (T-092). */
    suspend fun deleteCutStatus(accountId: String, cutStatusId: String, expectedCutStatusIds: List<String>): LibraryChange =
        change(accountId, ofCutStatus(cutStatusId), isOnlyForOwner = true) {
            val cut = checkCutStatuses(expectedCutStatusIds).withId(cutStatusId) { it.id } ?: cutStatusesChanged()
            deleteCutStatus(cut.id)
            changeOf()
        }

    /**
     * Runs one change of one wing. Increases the revision and the sharing counter of this wing by 1 when [block] doesn't throw.
     *
     * Each function that changes a wing goes through here, so a change of an item always ends its way back into a delivery (P-269).
     *
     * @param isOnlyForOwner no friend can ever see the changed data. Then the sharing counter stays: a friend can find out that it changed, from
     * the limit and the time of the comparisons that it causes.
     */
    internal suspend fun change(
        accountId: String,
        wing: WingOfCall,
        isOnlyForOwner: Boolean = false,
        block: AccountLibrary.() -> LibraryChange,
    ): LibraryChange = change(accountId, wing, { isOnlyForOwner }, block)

    /** @param isOnlyForOwner sees the library before the change */
    private suspend fun change(
        accountId: String,
        wing: WingOfCall,
        isOnlyForOwner: AccountLibrary.() -> Boolean,
        block: AccountLibrary.() -> LibraryChange,
    ): LibraryChange =
        database.write {
            val id = lockAccount(parseId(accountId))[AccountTable.id]
            val wings = AccountWings(id, instanceWings)
            val state = wings.opened(wing.find(id))
            val revision = state.revision + 1
            val library = AccountLibrary(this, id, state.wing)
            val isPrivate = library.isOnlyForOwner()
            val change = library.block()
            library.deliveries.forgetWaysBackOf(change.items.map { it.id } + change.removedItemIds)
            val deliveries = library.deliveries.finishChange()
            wings.setCounters(state.wing, revision, if (isPrivate) state.sharingCounter else state.sharingCounter + 1)
            change.copy(
                revision = revision,
                oldShelves = if (library.hasNewOldShelves) library.oldShelves() else null,
                cutStatuses = if (library.hasNewCutStatuses) library.cutStatuses() else null,
                deliveries = deliveries.changed,
                deliveryOrder = deliveries.order,
            )
        }
}

/** Finds the wing that a call changes: the one in the request, or the one of the entity that the request names. */
internal fun interface WingOfCall {
    /** Throws for an entity that the account doesn't have. */
    fun find(accountId: Uuid): Wing
}

internal fun inWing(wing: Wing) = WingOfCall { wing }

private fun ofItem(id: String) = WingOfCall { ItemTable.wingOf(it, id) ?: itemNotFound() }

private fun ofShelf(id: String) = WingOfCall { ShelfTable.wingOf(it, id) ?: shelfNotFound() }

private fun ofStatus(id: String) = WingOfCall { CustomStatusTable.wingOf(it, id) ?: statusNotFound() }

/** The IDs of these three can be old in a correct client, so an unknown one means that another device changed something. */
private fun ofCrate(itemIds: List<String>) = WingOfCall { ItemTable.wingOf(it, itemIds.first()) ?: crateChanged() }

private fun ofOldShelf(id: String) = WingOfCall { OldShelfTable.wingOf(it, id) ?: oldShelvesChanged() }

private fun ofCutStatus(id: String) = WingOfCall { CutStatusTable.wingOf(it, id) ?: cutStatusesChanged() }

private fun ofExperience(id: String) = WingOfCall { account ->
    val item = parseId(id)?.let { experience -> ExperienceTable.select(ExperienceTable.itemId).where { ExperienceTable.id eq experience }.singleOrNull()?.get(ExperienceTable.itemId) }
    item?.let { ItemTable.wingOf(account, it) } ?: experienceNotFound()
}

private fun ofLine(id: String) = WingOfCall { account ->
    val item = parseId(id)?.let { line ->
        CrossedOutLineTable.select(CrossedOutLineTable.itemId).where { CrossedOutLineTable.id eq line }.singleOrNull()?.get(CrossedOutLineTable.itemId)
    }
    item?.let { ItemTable.wingOf(account, it) } ?: lineNotFound()
}

internal fun WingTable.wingOf(accountId: Uuid, id: String): Wing? = parseId(id)?.let { wingOf(accountId, it) }

/** @param before the status at the old place, or `null` without one */
internal fun statusAt(place: Place, before: ItemStatus?): ItemStatus? = if (place is Place.OnShelf) before ?: ItemStatus.INITIAL else null

internal fun wishlistChanged(): Nothing =
    fail(ErrorKind.CHANGED_ELSEWHERE, "The wishlist changed. Try again.", RefusalReason.WISHLIST_CHANGED)

private fun crateChanged(): Nothing = fail(ErrorKind.WRONG_STATE, "The books in the crate changed. Look at them before you try again.")

private fun oldShelvesChanged(): Nothing =
    fail(ErrorKind.CHANGED_ELSEWHERE, "The labels on the ring changed. Look at them before you try again.")

private fun cutStatusesChanged(): Nothing = fail(ErrorKind.CHANGED_ELSEWHERE, "The cut ribbons changed. Look at them before you try again.")

/** The labels on the ring, when the user saw exactly these. */
private fun AccountLibrary.checkOldShelves(expectedIds: List<String>): List<OldShelf> =
    oldShelves().also { if (!it.hasIds(expectedIds) { shelf -> shelf.id }) oldShelvesChanged() }

private fun AccountLibrary.checkCutStatuses(expectedIds: List<String>): List<CutStatus> =
    cutStatuses().also { if (!it.hasIds(expectedIds) { status -> status.id }) cutStatusesChanged() }

private fun <T> List<T>.hasIds(expected: List<String>, id: (T) -> Uuid): Boolean =
    map(id).toSet() == expected.map(::parseId).toSet()

private fun <T> List<T>.withId(text: String, id: (T) -> Uuid): T? = parseId(text)?.let { wanted -> find { id(it) == wanted } }

private fun AccountLibrary.checkStatusLimit() {
    if (customStatuses().size >= LibraryLimits.MAX_CUSTOM_STATUSES) {
        fail(ErrorKind.LIMIT_REACHED, "You have ${LibraryLimits.MAX_CUSTOM_STATUSES} statuses of your own. Delete one first.", Refusal(max = LibraryLimits.MAX_CUSTOM_STATUSES))
    }
}

private fun Item.checkNotInCrate() {
    if (place == Place.Crate) fail(ErrorKind.WRONG_STATE, "This book is in the crate. Take it back first.", RefusalReason.ITEM_IN_CRATE)
}

/** The item is on the cart, and the user wrote nothing about it. */
private fun Item.checkUntouched() {
    checkNotInCrate()
    val isWritten = experiences.isNotEmpty() || opinion != null || privateNotes != null || crossedOut.isNotEmpty() || seasons.isNotEmpty() || totalMinutes != null
    if (place != Place.Cart || isWritten) {
        fail(ErrorKind.WRONG_STATE, "Only a new item on the cart can go away at once. Put this one into the crate.")
    }
}

private fun Item.checkOnShelf() {
    checkNotInCrate()
    if (place == Place.Cart) fail(ErrorKind.WRONG_STATE, "This book is on the cart. Move it to a shelf first.")
}

private val ItemKind.word: String get() = name.lowercase()

private fun wrongKind(kind: ItemKind) = Refusal(RefusalReason.WRONG_KIND, itemKind = kind)

/** Everything that the user did with an item keeps it off the wishlist. Copies, private notes, and crossed-out lines can go along. */
private fun Item.checkCanBeWish() {
    val reason = when {
        experiences.isNotEmpty() || opinion != null || seasons.any { it.opinion != null } -> RefusalReason.ITEM_HAS_LINES
        seasons.any { it.episodes > 0 } -> RefusalReason.ITEM_HAS_EPISODES
        totalMinutes != null -> RefusalReason.ITEM_HAS_PLAY_TIME
        else -> return
    }
    fail(ErrorKind.WRONG_STATE, "This ${kind.word} can't move to the cart: $reason.", Refusal(reason, itemKind = kind))
}

private fun checkSeason(season: Int?) {
    season?.let { validateSeasonNumber(it).orInvalid() }
}

private fun Item.checkHasSeason(season: Int?) = checkHas(ItemFact.SEASON, season)

private fun Item.checkHas(values: ExperienceValues) {
    checkHas(ItemFact.VENUE, values.venue)
    checkHas(ItemFact.EXTENT, values.extent)
    checkHas(ItemFact.MINUTES, values.minutes)
}

/** The database has the same rule. This check gives the call its error. */
private fun Item.checkHas(fact: ItemFact, value: Any?) {
    if (value != null && !fact.isOf(kind)) fail(ErrorKind.WRONG_STATE, "A ${kind.word} doesn't have this value: ${fact.name}.", wrongKind(kind))
}

/**
 * True when a save must keep the [stored] text as a crossed-out line. A text that the user saw and changed goes away (P-125).
 *
 * @param new `null` when the user crosses the text out
 */
/** @property shown the opinion that the user saw, or `null` for none */
class EndedOpinion(val shown: Opinion?)

private fun <T : Any> isKept(stored: T, new: T?, shown: T?): Boolean = new == null || (stored != new && stored != shown)

internal fun Target.check() {
    checkIndex(index)
    if (pose != null && place !is TargetPlace.OnShelf) invalid("Only an item on a shelf stands or lies.")
    if (tray == null) return
    if (place != TargetPlace.Cart) invalid("Only an item on the wishlist has a tray.", RefusalReason.WRONG_TRAY)
    checkIndex(tray.number)
    val isNextOpened = tray.opened == tray.number + 1 && tray.crossingItemIds.isNotEmpty()
    if (tray.opened != null && tray.opened != tray.number && !isNextOpened)
        invalid("Only the tray of the item or of the crossing items can be new.", RefusalReason.WRONG_TRAY)
}

private fun checkIndex(index: Int) {
    validateIndex(index, size = 0).orInvalid()
}

private fun List<Uuid>.inserted(id: Uuid, index: Int): List<Uuid> {
    val position = validateIndex(index, size).orInvalid()
    return take(position) + id + drop(position)
}

private fun ExperienceValues.checked() = ExperienceValues(
    date = date?.let { PartialDate.parse(it).orInvalid().toString() },
    ratingQuarters = checkedRating(ratingQuarters),
    review = checkedReview(review),
    venue = venue,
    extent = extent,
    minutes = minutes?.let { validatePlayMinutes(it).orInvalid() },
)

private fun OpinionValues.checked(): Opinion? = opinionOf(checkedRating(ratingQuarters), checkedReview(review))

private fun checkedRating(quarters: Int?): Int? = quarters?.let { Rating.ofQuarters(it).orInvalid().quarters }

private fun checkedReview(text: String?): String? = validateReview(text).orInvalid().ifEmpty { null }
