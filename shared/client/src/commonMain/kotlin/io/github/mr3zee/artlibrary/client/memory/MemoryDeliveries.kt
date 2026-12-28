package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.api.library.CratedBook
import io.github.mr3zee.artlibrary.api.library.CreateDeliveryResponse
import io.github.mr3zee.artlibrary.api.library.Delivery
import io.github.mr3zee.artlibrary.api.library.DeliveryLine
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.DeliverySource
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.LineResult
import io.github.mr3zee.artlibrary.api.library.SettledLine
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryRequest
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryResponse
import io.github.mr3zee.artlibrary.api.library.linesHereAlready
import io.github.mr3zee.artlibrary.client.library.DeliveryApi
import io.github.mr3zee.artlibrary.client.library.statusAt
import io.github.mr3zee.artlibrary.client.library.trays
import io.github.mr3zee.artlibrary.client.library.traysAfter
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.validateBatchKey
import io.github.mr3zee.artlibrary.domain.validateDeliveryLine
import io.github.mr3zee.artlibrary.domain.validateDeliverySize
import io.github.mr3zee.artlibrary.domain.wingOf

/** The deliveries with the rules of the server, see `library.proto`. [MemoryWing.apply] ends the way back of a changed item. */
internal class MemoryDeliveries(private val state: MemoryState, private val call: MemoryCalls, private val wing: Wing) : DeliveryApi {
    private fun wingOfDelivery(id: String): MemoryWing {
        val account = state.session()
        return account.wings.find { wing -> wing.library.deliveries.any { it.id == id } } ?: account.wing(wing)
    }

    private fun Library.delivery(id: String): Delivery = deliveries.find { it.id == id } ?: notFound("This delivery doesn't exist.")

    /** Replaces the lines of one delivery. Without a line, it goes away. */
    private fun Library.deliveriesWith(id: String, lines: List<DeliveryLine>) = deliveries.map { if (it.id == id) it.copy(lines = lines) else it }

    override suspend fun createDelivery(key: String, lines: List<String>): CreateDeliveryResponse = call {
        val session = state.session().wing(wing)
        validateBatchKey(key).orBadRequest()
        validateDeliverySize(lines.size).orBadRequest()
        val texts = lines.map { validateDeliveryLine(it).orBadRequest() }
        val library = session.library
        val old = session.deliveryKeys[key]?.takeIf { id -> library.deliveries.any { it.id == id } }
        if (old != null) return@call CreateDeliveryResponse(old, session.apply(MemoryChange()))

        val waiting = library.deliveries.map { if (library.isUnpacked(it)) it.copy(lines = library.unfinishedLines(it)) else it }
        if (waiting.sumOf { it.lines.size } + texts.size > LibraryLimits.MAX_DELIVERY_LINES) {
            val text = "Your deliveries have space for ${LibraryLimits.MAX_DELIVERY_LINES} lines. Unpack one first."
            fail(429, ApiErrorCode.DELIVERY_FULL, text, values = ApiErrorValues(max = LibraryLimits.MAX_DELIVERY_LINES))
        }
        val new = Delivery(
            id = state.nextId("delivery"),
            source = DeliverySource.LIST,
            ready = false,
            createdAt = state.clock.now().withoutNanos(),
            lines = texts.map { DeliveryLine(state.nextId("line"), it, DeliveryLineState.OPEN) },
        )
        val change = session.apply(MemoryChange(deliveries = waiting + new))
        session.deliveryKeys[key] = new.id
        CreateDeliveryResponse(new.id, change)
    }

    /** An app that closed with the trolley in the room didn't finish this delivery. */
    private fun Library.isUnpacked(delivery: Delivery): Boolean {
        val here = linesHereAlready(delivery)
        return delivery.lines.any { it.state == DeliveryLineState.TAKEN } && delivery.lines.none { it.state == DeliveryLineState.FOUND && it.id !in here }
    }

    /** The lines that stay when the trolley leaves for good. */
    private fun Library.unfinishedLines(delivery: Delivery): List<DeliveryLine> {
        val here = linesHereAlready(delivery)
        return delivery.lines.filter { it.state != DeliveryLineState.TAKEN && it.state != DeliveryLineState.TWICE && it.id !in here }
    }

    override suspend fun settleDelivery(deliveryId: String, lines: List<SettledLine>): LibraryChange = call {
        val session = wingOfDelivery(deliveryId)
        validateDeliverySize(lines.size).orBadRequest()
        if (lines.any { it.correctedText == null && it.result == null }) badRequest("Each line needs a new text or a result.")
        val kinds = lines.mapNotNull { it.result }.filter { it.checkedState() == DeliveryLineState.FOUND }.associate { result ->
            val id = result.recordId ?: badRequest("A line that was found needs its record.")
            val kind = if (id in state.editions) ItemKind.BOOK else state.records[id]?.kind
            id to (kind ?: fail(404, ApiErrorCode.EDITION_NOT_FOUND, "This edition doesn't exist."))
        }
        val library = session.library
        val current = library.delivery(deliveryId).lines.associateByTo(mutableMapOf()) { it.id }
        val taken = library.deliveries.flatMap { it.lines }.filter { it.state == DeliveryLineState.FOUND || it.state == DeliveryLineState.TAKEN }
            .mapNotNullTo(mutableSetOf()) { it.recordId }
        for (change in lines) {
            change.correctedText?.let { text ->
                val valid = validateDeliveryLine(text).orBadRequest()
                val line = current[change.lineId]?.takeIf { it.recordId == null } ?: deliveryChanged()
                current[line.id] = line.copy(text = valid, state = DeliveryLineState.OPEN)
            }
            val result = change.result ?: continue
            // Two devices can search at the same time, and the first result counts. A result for an older text is too late.
            val line = current[change.lineId]?.takeIf { it.state == DeliveryLineState.OPEN && it.text == result.text } ?: continue
            val record = result.recordId
            current[line.id] = if (result.state != DeliveryLineState.FOUND || record == null) line.copy(state = result.state) else {
                val kind = kinds.getValue(record)
                if (wingOf(kind) != session.wing) badRequest("The record belongs to another wing.")
                line.copy(state = if (taken.add(record)) DeliveryLineState.FOUND else DeliveryLineState.TWICE, kind = kind, recordId = record)
            }
        }
        session.apply(
            MemoryChange(
                deliveries = library.deliveriesWith(deliveryId, current.values.toList()),
                editions = kinds.keys.mapNotNull { state.editions[it]?.edition },
                records = kinds.keys.mapNotNull { state.records[it]?.toApi() },
            ),
        )
    }

    private fun LineResult.checkedState(): DeliveryLineState = when (state) {
        DeliveryLineState.FOUND, DeliveryLineState.NOT_FOUND, DeliveryLineState.NOT_AVAILABLE -> state
        else -> badRequest("A search doesn't have this result.")
    }

    override suspend fun stopDelivery(deliveryId: String): LibraryChange = call {
        val session = wingOfDelivery(deliveryId)
        val lines = session.library.delivery(deliveryId).lines
            .map { if (it.state == DeliveryLineState.OPEN) it.copy(state = DeliveryLineState.STOPPED) else it }
        session.apply(MemoryChange(deliveries = session.library.deliveriesWith(deliveryId, lines)))
    }

    override suspend fun postponeDelivery(deliveryId: String): LibraryChange = call {
        val session = wingOfDelivery(deliveryId)
        val delivery = session.library.delivery(deliveryId)
        session.apply(MemoryChange(deliveries = session.library.deliveries - delivery + delivery))
    }

    override suspend fun takeFromDelivery(deliveryId: String, request: TakeFromDeliveryRequest): TakeFromDeliveryResponse = call {
        val session = wingOfDelivery(deliveryId)
        val (lineIds, target) = request
        val place = target.place
        request.check()
        val library = session.library
        val delivery = library.delivery(deliveryId)
        library.checkPlace(place)
        if (!delivery.ready) conflict(ApiErrorCode.DELIVERY_SEARCHING, "The search for this delivery isn't complete.")
        val waiting = delivery.lines.filter { it.state == DeliveryLineState.FOUND }.associateBy { it.id }
        val here = library.linesHereAlready(delivery)
        val taken = lineIds.map { waiting[it] ?: deliveryChanged() }.withIndex().filter { it.value.id !in here }
        val items = taken.map { (_, line) ->
            LibraryItem(
                id = state.nextId("item"),
                kind = checkNotNull(line.kind),
                recordId = checkNotNull(line.recordId),
                place = place,
                status = if (place == ItemPlace.Crate) StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED) else statusAt(place, before = null),
                addedAt = state.clock.now(),
            )
        }
        val itemIds = taken.map { it.value.id }.zip(items.map { it.id }).toMap()
        val lines = delivery.lines.mapNotNull { line ->
            val item = itemIds[line.id]
            if (item == null) line else if (request.canComeBack) line.copy(state = DeliveryLineState.TAKEN, itemId = item) else null
        }
        val change = when {
            items.isEmpty() -> MemoryChange()
            place == ItemPlace.Crate -> {
                checkSpaceInCrate(library.crate.size + items.size)
                MemoryChange(crate = library.crate + items.map { CratedBook(it) })
            }
            else -> {
                val before = library.idsAt(place)
                val index = target.index.coerceAtMost(before.size)
                val order = before.take(index) + items.map { it.id } + before.drop(index)
                val trays = if (place == ItemPlace.Cart) library.traysWith(request, order, items.map { it.id }, taken.map { it.index }) else null
                library.changeLists(mapOf(place to order), items).copy(cartTrays = trays)
            }
        }
        val kept = if (items.isEmpty()) session.kept else session.kept.withoutHandOrders(listOf(place))
        val answer = session.apply(change.copy(deliveries = library.deliveriesWith(deliveryId, lines)), kept)
        TakeFromDeliveryResponse(lineIds.filter { it in here }, answer)
    }

    /** The rules that don't depend on the library. */
    private fun TakeFromDeliveryRequest.check() {
        if (lineIds.isEmpty()) badRequest("Select the lines that get a place.")
        if (lineIds.distinct().size != lineIds.size) badRequest("A line is in the request twice.")
        checkIndex(target.index)
        if (target.place != ItemPlace.Crate) checkTarget(target)
        if (target.pose != null) badRequest("A new item stands.")
        if (target.tray != null && (lineIds.size > 1 || target.place != ItemPlace.Cart)) wrongTray("Only one line can have a tray with crossing items.")
        if (canComeBack && target.place == ItemPlace.Crate) badRequest("Nothing comes back from the crate.")
        if (trays.isEmpty()) return
        if (target.place != ItemPlace.Cart || target.tray != null) wrongTray("Only a line that goes to the wishlist has a number of a tray.")
        if (trays.size != lineIds.size) wrongTray("Each line needs the number of its tray.")
        if (trays.first() < 0 || trays.zipWithNext().any { (tray, next) -> next - tray !in 0..1 }) wrongTray("The numbers of the trays go up one by one.")
    }

    /**
     * @param order the wishlist with the new items
     * @param indexes the index of the line of each new item in the request
     */
    private fun Library.traysWith(request: TakeFromDeliveryRequest, order: List<String>, newIds: List<String>, indexes: List<Int>): List<Int> {
        val old = trays.orEmpty()
        if (request.trays.isNotEmpty()) {
            val last = old.values.maxOrNull()
            val new = indexes.map(request.trays::get)
            if (request.target.index != cart.size || new.first() !in (last ?: 0)..(last ?: -1) + 1) wishlistChanged(ApiErrorCode.DELIVERY_CHANGED)
            return cart.map(old::getValue) + new
        }
        // Several items go to the tray of the item beside them.
        val first = newIds.first()
        val alone = order.filter { it == first || it !in newIds }
        val trays = traysAfter(old, alone, first, request.target.tray) ?: wishlistChanged(ApiErrorCode.DELIVERY_CHANGED)
        val byId = alone.zip(trays).toMap()
        return order.map { byId[it] ?: byId.getValue(first) }
    }

    override suspend fun bringBackDelivery(deliveryId: String): LibraryChange = call {
        val session = wingOfDelivery(deliveryId)
        val library = session.library
        val delivery = library.delivery(deliveryId)
        val ids = delivery.lines.mapNotNullTo(mutableSetOf()) { it.itemId }
        if (ids.isEmpty()) deliveryChanged()
        val places = library.items.filter { it.id in ids }.map { it.place }.distinct()
        val lines = delivery.lines.map { if (it.itemId == null) it else it.copy(state = DeliveryLineState.FOUND, itemId = null) }
        val change = library.changeLists(places.associateWith { library.idsAt(it) - ids })
        session.apply(
            change.copy(removedItemIds = ids.toList(), deliveries = library.deliveriesWith(deliveryId, lines)),
            session.kept.withoutHandOrders(places),
        )
    }

    override suspend fun finishDelivery(deliveryId: String): LibraryChange = call {
        val session = wingOfDelivery(deliveryId)
        val library = session.library
        session.apply(MemoryChange(deliveries = library.deliveriesWith(deliveryId, library.unfinishedLines(library.delivery(deliveryId)))))
    }

    override suspend fun dropDeliveryLines(deliveryId: String, lineIds: List<String>): LibraryChange = call {
        val session = wingOfDelivery(deliveryId)
        if (lineIds.isEmpty()) badRequest("Select the lines that go away.")
        val library = session.library
        val (dropped, rest) = library.delivery(deliveryId).lines.partition { it.id in lineIds }
        if (dropped.size != lineIds.distinct().size || dropped.any { it.state == DeliveryLineState.TAKEN }) deliveryChanged()
        val givenUp = dropped.filter { it.state == DeliveryLineState.FOUND }.mapNotNullTo(mutableSetOf()) { it.recordId }
        // When another line has the same record, the user still wants it from there.
        val deliveries = library.deliveriesWith(deliveryId, rest).map { delivery ->
            delivery.copy(lines = delivery.lines.map { line ->
                if (line.state == DeliveryLineState.TWICE && givenUp.remove(line.recordId)) line.copy(state = DeliveryLineState.FOUND) else line
            })
        }
        session.apply(MemoryChange(deliveries = deliveries))
    }
}

/** The item got its place in another way, so nothing waits for it any more. */
internal fun List<Delivery>.withoutWaiting(kind: ItemKind, recordId: String): List<Delivery> = map { delivery ->
    delivery.copy(lines = delivery.lines.filterNot { it.state == DeliveryLineState.FOUND && it.kind == kind && it.recordId == recordId })
}

private fun deliveryChanged(): Nothing = conflict(ApiErrorCode.DELIVERY_CHANGED, "The delivery changed. Look at it before you try again.")

private fun wrongTray(message: String): Nothing = badRequest(message, ApiErrorReason.WRONG_TRAY)
