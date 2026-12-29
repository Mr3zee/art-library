package io.github.mr3zee.artlibrary.api.library

import io.github.mr3zee.artlibrary.domain.ItemKind
import kotlin.time.Instant
import kotlinx.serialization.Serializable

/**
 * A list of new things that waits until the user gives each thing its place (P-239). A waiting thing isn't an item: no list of [Library] has it, and no
 * friend learns of it.
 *
 * @property ready false until the first search is complete, or until the user ends it (P-271). It never goes back to false.
 * @property lines in the order of the list. At least one.
 */
@Serializable
data class Delivery(val id: String, val source: DeliverySource, val ready: Boolean, val createdAt: Instant, val lines: List<DeliveryLine>)

enum class DeliverySource {
    /** The user wrote or pasted a list. */
    LIST,
}

/**
 * @property text what the user wrote
 * @property kind present for [DeliveryLineState.FOUND], [DeliveryLineState.TWICE], and [DeliveryLineState.TAKEN], as [recordId]
 * @property recordId the ID of an edition in [Library.editions], or of a record in [Library.records]
 * @property itemId only for [DeliveryLineState.TAKEN]: the new item in the library. It has the ID of the line.
 */
@Serializable
data class DeliveryLine(
    val id: String,
    val text: String,
    val state: DeliveryLineState,
    val kind: ItemKind? = null,
    val recordId: String? = null,
    val itemId: String? = null,
)

enum class DeliveryLineState {
    /** The search didn't answer yet. */
    OPEN,

    /** It waits for a place. See [Library.linesHereAlready] for a thing that the user has. */
    FOUND,
    NOT_FOUND,

    /** The sources of the catalog didn't answer. */
    NOT_AVAILABLE,

    /** The user ended the search before the answer. */
    STOPPED,

    /** Another line of a waiting delivery has the same record. */
    TWICE,

    /** It has a place, and "Bring them back" can take the step back (P-269). */
    TAKEN,
}

/** The IDs of the [DeliveryLineState.FOUND] lines whose record is in the library already, on the wishlist, or in the crate. They get no second place. */
fun Library.linesHereAlready(delivery: Delivery): Set<String> {
    val own = (items + crate.map { it.item }).mapTo(mutableSetOf()) { it.recordId }
    return delivery.lines.filter { it.state == DeliveryLineState.FOUND && it.recordId in own }.mapTo(mutableSetOf()) { it.id }
}

/**
 * The body of `POST /api/v1/library/deliveries?wing=BOOKS`.
 *
 * @property key the client makes it. A second request with the same key returns the delivery of the first one, so a client can send it again.
 * @property lines each text has 1 to 40 characters
 */
@Serializable
data class CreateDeliveryRequest(val key: String, val lines: List<String>)

@Serializable
data class CreateDeliveryResponse(val deliveryId: String, val change: LibraryChange)

/** The body of `PUT /api/v1/library/deliveries/{deliveryId}/lines`. */
@Serializable
data class SettleDeliveryRequest(val lines: List<SettledLine>)

/**
 * A new text, a result of the search, or both.
 *
 * @property correctedText the line gets this text, and the search starts again. Only for a line without a record.
 * @property result what the search found for the text of the line. The server ignores a result for another text, and a second result.
 */
@Serializable
data class SettledLine(val lineId: String, val correctedText: String? = null, val result: LineResult? = null)

/**
 * @property text what the client looked for
 * @property state [DeliveryLineState.FOUND], [DeliveryLineState.NOT_FOUND], or [DeliveryLineState.NOT_AVAILABLE]
 * @property recordId only for [DeliveryLineState.FOUND]
 */
@Serializable
data class LineResult(val text: String, val state: DeliveryLineState, val recordId: String? = null)

/**
 * The body of `POST /api/v1/library/deliveries/{deliveryId}/take`.
 *
 * @property lineIds the new items get this order. Each item has the ID of its line, so a client can show it before the answer.
 * @property target without a pose. Only one line can have [ItemTarget.tray]. For [ItemPlace.Crate], the index has no effect.
 * @property trays only for several lines that go behind the last thing of the wishlist: the tray of each line. [ItemTarget.index] is the length of the
 *   wishlist that the client knows, and with another one the request fails with `WISHLIST_CHANGED`. Empty: all lines go to one tray.
 * @property canComeBack the lines stay as [DeliveryLineState.TAKEN]. Not for the crate.
 */
@Serializable
data class TakeFromDeliveryRequest(
    val lineIds: List<String>, val target: ItemTarget, val trays: List<Int> = emptyList(), val canComeBack: Boolean = false,
)

/** @property skippedLineIds the lines whose record is in the library already. They got no place. */
@Serializable
data class TakeFromDeliveryResponse(val skippedLineIds: List<String>, val change: LibraryChange)

/**
 * The body of `POST /api/v1/library/deliveries/{deliveryId}/drop`. The server deletes exactly these lines, or none.
 *
 * @property lineIds at least one line that the user saw
 */
@Serializable
data class DropDeliveryLinesRequest(val lineIds: List<String>)
