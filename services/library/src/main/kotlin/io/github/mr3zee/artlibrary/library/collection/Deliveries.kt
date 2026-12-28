package io.github.mr3zee.artlibrary.library.collection

import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.validateBatchKey
import io.github.mr3zee.artlibrary.domain.validateDeliveryLine
import io.github.mr3zee.artlibrary.domain.validateDeliverySize
import io.github.mr3zee.artlibrary.domain.wingOf
import io.github.mr3zee.artlibrary.library.DeliveryTable
import io.github.mr3zee.artlibrary.library.ErrorKind
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.fail
import io.github.mr3zee.artlibrary.library.invalid
import io.github.mr3zee.artlibrary.library.notFound
import io.github.mr3zee.artlibrary.library.nowInMicros
import io.github.mr3zee.artlibrary.library.orInvalid
import io.github.mr3zee.artlibrary.library.parseId
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.anyFrom
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.deleteWhere

// The lists of new things that wait for a place (P-239, P-267, P-269, P-271). `library.proto` has the rules of each function.

/** @param key a second call with the same key returns the delivery of the first one */
internal suspend fun Libraries.createDelivery(accountId: String, wing: Wing, key: String, texts: List<String>): Created {
    validateBatchKey(key).orInvalid()
    validateDeliverySize(texts.size).orInvalid()
    val lines = texts.map { validateDeliveryLine(it).orInvalid() }
    val newId = Uuid.random()
    var deliveryId = newId
    val change = change(accountId, inWing(wing), isOnlyForOwner = true) {
        val old = deliveries.withKey(key)
        if (old != null) {
            deliveryId = old
            deliveries.touch(old)
        } else {
            val waiting = deliveries.all().filterNot { finishIfUnpacked(it) }
            if (waiting.sumOf { it.lines.size } + lines.size > maxDeliveryLines) {
                fail(ErrorKind.LIMIT_REACHED, "Your deliveries have space for $maxDeliveryLines lines. Unpack one first.", Refusal(max = maxDeliveryLines))
            }
            deliveries.insert(newId, key, clock.nowInMicros(), lines)
        }
        changeOf()
    }
    return Created(deliveryId, change)
}

/** An app that closed with the trolley in the room didn't finish its delivery. Returns true when nothing is left of it. */
private fun AccountLibrary.finishIfUnpacked(delivery: Delivery): Boolean {
    if (delivery.lines.none { it.state == DeliveryLineState.TAKEN }) return false
    val own = ownRecordsOf(delivery)
    if (delivery.lines.any { it.state == DeliveryLineState.FOUND && it.recordId !in own }) return false
    return finish(delivery, own)
}

/** Takes the changes in their order, so a correction and a result for the same line can come together. */
internal suspend fun Libraries.settleDeliveryLines(accountId: String, deliveryId: String, changes: List<LineChange>): LibraryChange {
    validateDeliverySize(changes.size).orInvalid()
    val checked = changes.map { if (it is LineChange.Correction) it.copy(text = validateDeliveryLine(it.text).orInvalid()) else it }
    val records = checked.mapNotNull { ((it as? LineChange.Result)?.outcome as? LineOutcome.Found)?.recordId }
        .associateWith { parseId(it) ?: invalid("The record ID isn't valid.") }
    return changeDelivery(accountId, deliveryId) { delivery ->
        val lines = delivery.lines.associateByTo(mutableMapOf()) { it.id }
        val taken = deliveries.all().flatMap { it.lines }.filter { it.state == DeliveryLineState.FOUND || it.state == DeliveryLineState.TAKEN }
            .mapTo(mutableSetOf()) { it.kind to it.recordId }
        for (change in checked) {
            val line = parseId(change.lineId)?.let(lines::get)
            val settled = when (change) {
                is LineChange.Correction -> {
                    if (line == null || line.recordId != null) deliveryChanged()
                    line.copy(text = change.text, state = DeliveryLineState.OPEN)
                }
                is LineChange.Result -> {
                    // Two devices can search at the same time, and the first result counts. A result for an older text is too late.
                    if (line == null || line.state != DeliveryLineState.OPEN || line.text != change.text) continue
                    when (val outcome = change.outcome) {
                        LineOutcome.NotFound -> line.copy(state = DeliveryLineState.NOT_FOUND)
                        LineOutcome.NotAvailable -> line.copy(state = DeliveryLineState.NOT_AVAILABLE)
                        is LineOutcome.Found -> {
                            if (wingOf(outcome.kind) != wing) invalid("The record belongs to another wing.")
                            val record = records.getValue(outcome.recordId)
                            val state = if (taken.add(outcome.kind to record)) DeliveryLineState.FOUND else DeliveryLineState.TWICE
                            line.copy(state = state, kind = outcome.kind, recordId = record)
                        }
                    }
                }
            }
            lines[settled.id] = settled
            deliveries.update(delivery.id, settled)
        }
        changeOf()
    }
}

/** "Stop here" (P-271). A line whose search didn't end can be looked for again. */
internal suspend fun Libraries.stopDelivery(accountId: String, deliveryId: String): LibraryChange = changeDelivery(accountId, deliveryId) { delivery ->
    for (line in delivery.lines) {
        if (line.state == DeliveryLineState.OPEN) deliveries.update(delivery.id, line.copy(state = DeliveryLineState.STOPPED))
    }
    changeOf()
}

/** "Later" (P-267). */
internal suspend fun Libraries.postponeDelivery(accountId: String, deliveryId: String): LibraryChange = changeDelivery(accountId, deliveryId) { delivery ->
    deliveries.moveToEnd(delivery.id)
    changeOf()
}

/**
 * Makes an item of each line, in the order of [lineIds].
 *
 * @param target one line can have a tray, and it follows the rules of an item that is added alone
 * @param trays the tray of each line, or empty. Only for the wishlist, and only behind its last item, so no other item changes its tray (P-235).
 * @param canComeBack [bringBackDelivery] can take the step back
 */
internal suspend fun Libraries.takeFromDelivery(
    accountId: String, deliveryId: String, lineIds: List<String>, target: Target, trays: List<Int>, canComeBack: Boolean,
): Taken {
    if (lineIds.isEmpty()) invalid("Select the lines that get a place.")
    if (lineIds.distinct().size != lineIds.size) invalid("A line is in the request twice.")
    target.check()
    if (target.pose != null) invalid("A new item stands.")
    if (target.tray != null && lineIds.size > 1) invalid("Only one line can have a tray with crossing items.", RefusalReason.WRONG_TRAY)
    checkTrays(target, trays, lineIds.size)
    if (canComeBack && target.place == TargetPlace.Crate) invalid("Nothing comes back from the crate.")
    var skipped = emptyList<Uuid>()
    // No friend sees the crate.
    val change = change(accountId, ofDelivery(deliveryId), isOnlyForOwner = target.place == TargetPlace.Crate) {
        val delivery = deliveries.delivery(checkNotNull(parseId(deliveryId)))
        val place = place(target.place)
        if (!delivery.ready) fail(ErrorKind.WRONG_STATE, "The search for this delivery isn't complete.")
        val linesById = delivery.lines.filter { it.state == DeliveryLineState.FOUND }.associateBy { it.id }
        val lines = lineIds.map { id -> parseId(id)?.let(linesById::get) ?: deliveryChanged() }
        val own = ownRecordsOf(delivery)
        skipped = lines.filter { it.recordId in own }.map { it.id }
        val taken = lines.withIndex().filter { it.value.recordId !in own }
        val itemIds = taken.associate { it.value.id to Uuid.random() }

        val before = itemIds(place)
        if (place == Place.Crate) checkSpaceInCrate(before.size + taken.size)
        val index = if (place == Place.Crate) before.size else target.index.coerceAtMost(before.size)
        val order = before.take(index) + itemIds.values + before.drop(index)
        val allTrays = when {
            place != Place.Cart || taken.isEmpty() -> emptyMap()
            trays.isEmpty() -> traysOf(this, target.tray, order, itemIds.values.toList())
            else -> traysBehind(before, target.index, taken.associate { itemIds.getValue(it.value.id) to trays[it.index] })
        }
        val now = clock.nowInMicros()
        val items = taken.map { (_, line) ->
            val id = itemIds.getValue(line.id)
            Item(
                id = id,
                kind = checkNotNull(line.kind),
                recordId = checkNotNull(line.recordId),
                place = place,
                status = if (place == Place.Crate) ItemStatus.INITIAL else statusAt(place, before = null),
                format = null,
                experiences = emptyList(),
                addedAt = now,
                hidden = false,
                tray = allTrays[id],
            )
        }
        val positions = order.withIndex().associate { (position, id) -> id to position }
        for (item in items) insertItem(item, positions.getValue(item.id))
        setItemOrder(order)
        setTrays(allTrays)
        if (items.isNotEmpty()) forgetHandOrder(place)

        if (canComeBack) {
            for ((_, line) in taken) deliveries.update(delivery.id, line.copy(state = DeliveryLineState.TAKEN, itemId = itemIds.getValue(line.id)))
        } else deliveries.delete(delivery.id, taken.map { it.value })
        // The items in the crate are only in the list of the crate.
        changeOf(place, items = if (place == Place.Crate) emptyList() else items)
    }
    return Taken(skipped, change)
}

/** The rules that don't depend on the wishlist. */
private fun checkTrays(target: Target, trays: List<Int>, lines: Int) {
    if (trays.isEmpty()) return
    fun wrong(message: String): Nothing = invalid(message, RefusalReason.WRONG_TRAY)
    if (target.place != TargetPlace.Cart || target.tray != null) wrong("Only a line that goes to the wishlist has a number of a tray.")
    if (trays.size != lines) wrong("Each line needs the number of its tray.")
    if (trays.first() < 0 || trays.zipWithNext().any { (tray, next) -> next - tray !in 0..1 }) wrong("The numbers of the trays go up one by one.")
}

/** Several items without the number of a tray go to the tray of the item beside them. */
private fun Libraries.traysOf(library: AccountLibrary, tray: TargetTray?, order: List<Uuid>, itemIds: List<Uuid>): Map<Uuid, Int> {
    val first = itemIds.first()
    val trays = library.traysAt(tray, order.filter { it == first || it !in itemIds }, first)
    return trays + itemIds.associateWith { trays.getValue(first) }
}

/** @param index the number of items on the wishlist that the client counted */
private fun AccountLibrary.traysBehind(wishlist: List<Uuid>, index: Int, trays: Map<Uuid, Int>): Map<Uuid, Int> {
    val old = trays()
    val last = old.values.maxOrNull()
    val first = trays.values.first()
    if (index != wishlist.size || first !in (last ?: 0)..(last ?: -1) + 1) wishlistChanged()
    return old + trays
}

/**
 * "Bring them back" (P-269): the items go away, and their lines wait again. An item that the user changed has no way back any more, so nothing that the
 * user wrote is deleted.
 */
internal suspend fun Libraries.bringBackDelivery(accountId: String, deliveryId: String): LibraryChange =
    changeDelivery(accountId, deliveryId, isOnlyForOwner = false) { delivery ->
        val lines = delivery.lines.filter { it.state == DeliveryLineState.TAKEN }
        if (lines.isEmpty()) deliveryChanged()
        val items = items(lines.map { checkNotNull(it.itemId) })
        val places = items.map { it.place }.distinct().toTypedArray()
        ItemTable.deleteWhere { id eq anyFrom(items.map { it.id }) }
        forgetHandOrder(*places)
        for (place in places) setItemOrder(itemIds(place))
        for (line in lines) deliveries.update(delivery.id, line.copy(state = DeliveryLineState.FOUND, itemId = null))
        changeOf(*places).copy(removedItemIds = items.map { it.id })
    }

/** The trolley left the room for good. */
internal suspend fun Libraries.finishDelivery(accountId: String, deliveryId: String): LibraryChange = changeDelivery(accountId, deliveryId) { delivery ->
    finish(delivery, ownRecordsOf(delivery))
    changeOf()
}

/** Deletes the lines that need nothing more from the user. Returns true when nothing is left. */
private fun AccountLibrary.finish(delivery: Delivery, own: Set<Uuid>): Boolean {
    val done = delivery.lines.filter { line ->
        line.state == DeliveryLineState.TAKEN || line.state == DeliveryLineState.TWICE || (line.state == DeliveryLineState.FOUND && line.recordId in own)
    }
    deliveries.delete(delivery.id, done)
    return done.size == delivery.lines.size
}

private fun AccountLibrary.ownRecordsOf(delivery: Delivery): Set<Uuid> = ownRecords(delivery.lines.mapNotNull { it.recordId })

/** Strikes out exactly these lines, or none. */
internal suspend fun Libraries.dropDeliveryLines(accountId: String, deliveryId: String, lineIds: List<String>): LibraryChange {
    if (lineIds.isEmpty()) invalid("Select the lines that go away.")
    return changeDelivery(accountId, deliveryId) { delivery ->
        val linesById = delivery.lines.filter { it.state != DeliveryLineState.TAKEN }.associateBy { it.id }
        val dropped = lineIds.map { id -> parseId(id)?.let(linesById::get) ?: deliveryChanged() }.distinct()
        deliveries.delete(delivery.id, dropped)
        waitInsteadOf(dropped.filter { it.state == DeliveryLineState.FOUND })
        changeOf()
    }
}

/** The user gave these lines up. When another line has the same record, the user still wants it from there. */
private fun AccountLibrary.waitInsteadOf(dropped: List<DeliveryLine>) {
    if (dropped.isEmpty()) return
    val twice = deliveries.all().flatMap { delivery -> delivery.lines.filter { it.state == DeliveryLineState.TWICE }.map { delivery.id to it } }
    for (line in dropped) {
        val (delivery, other) = twice.find { (_, other) -> other.kind == line.kind && other.recordId == line.recordId } ?: continue
        deliveries.update(delivery, other.copy(state = DeliveryLineState.FOUND))
    }
}

/** Most changes of a delivery are only for the owner: no friend can ever learn that something waits. */
private suspend fun Libraries.changeDelivery(
    accountId: String, deliveryId: String, isOnlyForOwner: Boolean = true, block: AccountLibrary.(Delivery) -> LibraryChange,
): LibraryChange = change(accountId, ofDelivery(deliveryId), isOnlyForOwner) {
    val delivery = deliveries.delivery(checkNotNull(parseId(deliveryId)))
    deliveries.touch(delivery.id)
    block(delivery)
}

private fun ofDelivery(id: String) = WingOfCall { DeliveryTable.wingOf(it, id) ?: deliveryNotFound() }

internal fun deliveryNotFound(): Nothing = notFound("This delivery doesn't exist.")

private fun deliveryChanged(): Nothing = fail(ErrorKind.CHANGED_ELSEWHERE, "The delivery changed. Look at it before you try again.")
