package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.library.CreateDeliveryResponse
import io.github.mr3zee.artlibrary.api.library.Delivery
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.SettledLine
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryRequest
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryResponse
import io.github.mr3zee.artlibrary.domain.LibraryLimits

/**
 * The lists of new things that wait for a place in one wing. The rules of [LibraryApi] are valid here too, except for [createDelivery].
 *
 * An unknown delivery fails with [ApiErrorCode.NOT_FOUND], also when it is empty now.
 */
interface DeliveryApi {
    /**
     * Keeps a list. Its search starts after this call, so no list gets lost. A delivery that has only [DeliveryLineState.TAKEN] lines goes away.
     *
     * Fails with [ApiErrorCode.DELIVERY_FULL] when the wing would have more than [LibraryLimits.MAX_DELIVERY_LINES] lines.
     *
     * @param key the same key gives the same delivery. So after an unknown result, the client can send the call again with it.
     */
    suspend fun createDelivery(key: String, lines: List<String>): CreateDeliveryResponse

    /**
     * Writes results of the search and new texts of lines. A result has no effect when its line has another text now, or a result already. A new text
     * for a line that is gone or that has a record fails with [ApiErrorCode.DELIVERY_CHANGED].
     */
    suspend fun settleDelivery(deliveryId: String, lines: List<SettledLine>): LibraryChange

    /** Ends the search (P-271): each open line becomes [DeliveryLineState.STOPPED], and [Delivery.ready] is true. */
    suspend fun stopDelivery(deliveryId: String): LibraryChange

    /** Puts the delivery behind the others in [Library.deliveries] (P-267). */
    suspend fun postponeDelivery(deliveryId: String): LibraryChange

    /**
     * Gives lines their place. The new items have the status and the tray that [LibraryApi.addItem] gives. Either all lines get a place, or none, except for the
     * ones in the answer that are in the library already.
     *
     * Fails with [ApiErrorCode.DELIVERY_SEARCHING] before the delivery is ready, with [ApiErrorCode.DELIVERY_CHANGED] when a line doesn't wait any more,
     * with [ApiErrorReason.WISHLIST_CHANGED] when the trays don't fit, and with [ApiErrorCode.CRATE_FULL].
     */
    suspend fun takeFromDelivery(deliveryId: String, request: TakeFromDeliveryRequest): TakeFromDeliveryResponse

    /**
     * "Bring them back" (P-269): the items of the [DeliveryLineState.TAKEN] lines go away, and the lines wait again. An item that the user changed since then
     * has no such line any more, so it stays. Without such a line, the call fails with [ApiErrorCode.DELIVERY_CHANGED].
     */
    suspend fun bringBackDelivery(deliveryId: String): LibraryChange

    /** The trolley left for good. The way back ends. The lines that wait and the lines without a record stay. */
    suspend fun finishDelivery(deliveryId: String): LibraryChange

    /**
     * Deletes these lines. When one of them is gone or has a place, the call fails with [ApiErrorCode.DELIVERY_CHANGED] and deletes nothing.
     *
     * @param lineIds at least one line that the user saw
     */
    suspend fun dropDeliveryLines(deliveryId: String, lineIds: List<String>): LibraryChange
}
