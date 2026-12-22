package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.AddReadResponse
import io.github.mr3zee.artlibrary.api.library.ApplyResult
import io.github.mr3zee.artlibrary.api.library.CreateCustomStatusResponse
import io.github.mr3zee.artlibrary.api.library.CreateShelfResponse
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.with
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.notImplementedInWpc
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ShelfSort

/**
 * The library of the signed-in account.
 *
 * Each function that changes the library returns a [LibraryChange]. Apply it to the last state with
 * [Library.with].
 *
 * Rules for a view model:
 * - Send the changes one at a time.
 * - Load the library again when [Library.with] returns [ApplyResult.ReloadNeeded].
 * - After a [GatewayException] with a status from 500 or without a status, the result is unknown: the change can be
 *   stored. Load the library again. Don't send the change again automatically.
 */
interface LibraryApi {
    suspend fun getLibrary(): Library

    /**
     * Adds a stored edition. On a shelf, the item gets the status [BuiltInStatus.UNREAD]. An edition that
     * the account has fails with [ApiErrorCode.ALREADY_IN_LIBRARY].
     */
    suspend fun addItem(editionId: String, target: ItemTarget): AddItemResponse

    /**
     * Moves an item. From the cart to a shelf, the status becomes [BuiltInStatus.UNREAD]. From a shelf to
     * the cart, the item loses its status. An item with reads can't move to the cart
     * ([ApiErrorCode.ITEM_HAS_READS]).
     */
    suspend fun moveItem(itemId: String, target: ItemTarget): LibraryChange

    /** Deletes an item with its reads. */
    suspend fun removeItem(itemId: String): LibraryChange

    /** Fails with [ApiErrorCode.ITEM_NOT_IN_LIBRARY] for an item on the cart. */
    suspend fun setStatus(itemId: String, status: StatusRef): LibraryChange

    /** @param format `null` deletes the format */
    suspend fun setFormat(itemId: String, format: BookFormat?): LibraryChange

    /**
     * Adds a read. The status [BuiltInStatus.UNREAD] or [BuiltInStatus.READING] becomes
     * [BuiltInStatus.READ]. Fails with [ApiErrorCode.ITEM_NOT_IN_LIBRARY] for an item on the cart.
     */
    suspend fun addRead(itemId: String, request: ReadRequest): AddReadResponse

    /** Replaces the date, the rating, and the review. The status of the item stays. */
    suspend fun updateRead(readId: String, request: ReadRequest): LibraryChange

    /** Deletes a read. The status of the item stays. */
    suspend fun deleteRead(readId: String): LibraryChange

    /** @param index the position in the bookcase, with the rules of [ItemTarget.index] */
    suspend fun createShelf(name: String, index: Int): CreateShelfResponse

    suspend fun renameShelf(shelfId: String, name: String): LibraryChange

    /** @param index the position in the bookcase, with the rules of [ItemTarget.index] */
    suspend fun moveShelf(shelfId: String, index: Int): LibraryChange

    /**
     * Sets the order of all items on a shelf, for example the result of [ShelfSort.order].
     * [ApiErrorCode.SHELF_CHANGED] means that [itemIds] doesn't have the current items of the shelf.
     */
    suspend fun reorderShelf(shelfId: String, itemIds: List<String>): LibraryChange

    /**
     * Deletes a shelf. Its items move to the end of another shelf. The only shelf, and a shelf with items
     * without [moveItemsToShelfId], fail with [ApiErrorCode.SHELF_NOT_DELETABLE].
     */
    suspend fun deleteShelf(shelfId: String, moveItemsToShelfId: String? = null): LibraryChange

    suspend fun createCustomStatus(request: CustomStatusRequest): CreateCustomStatusResponse

    suspend fun updateCustomStatus(statusId: String, request: CustomStatusRequest): LibraryChange

    /** @param replacement the new status of each item that has the deleted status */
    suspend fun deleteCustomStatus(statusId: String, replacement: BuiltInStatus): LibraryChange
}

internal class HttpLibraryApi : LibraryApi {
    override suspend fun getLibrary(): Library = notImplementedInWpc()
    override suspend fun addItem(editionId: String, target: ItemTarget): AddItemResponse = notImplementedInWpc()
    override suspend fun moveItem(itemId: String, target: ItemTarget): LibraryChange = notImplementedInWpc()
    override suspend fun removeItem(itemId: String): LibraryChange = notImplementedInWpc()
    override suspend fun setStatus(itemId: String, status: StatusRef): LibraryChange = notImplementedInWpc()
    override suspend fun setFormat(itemId: String, format: BookFormat?): LibraryChange = notImplementedInWpc()
    override suspend fun addRead(itemId: String, request: ReadRequest): AddReadResponse = notImplementedInWpc()
    override suspend fun updateRead(readId: String, request: ReadRequest): LibraryChange = notImplementedInWpc()
    override suspend fun deleteRead(readId: String): LibraryChange = notImplementedInWpc()
    override suspend fun createShelf(name: String, index: Int): CreateShelfResponse = notImplementedInWpc()
    override suspend fun renameShelf(shelfId: String, name: String): LibraryChange = notImplementedInWpc()
    override suspend fun moveShelf(shelfId: String, index: Int): LibraryChange = notImplementedInWpc()

    override suspend fun reorderShelf(shelfId: String, itemIds: List<String>): LibraryChange = notImplementedInWpc()

    override suspend fun deleteShelf(shelfId: String, moveItemsToShelfId: String?): LibraryChange =
        notImplementedInWpc()

    override suspend fun createCustomStatus(request: CustomStatusRequest): CreateCustomStatusResponse =
        notImplementedInWpc()

    override suspend fun updateCustomStatus(statusId: String, request: CustomStatusRequest): LibraryChange =
        notImplementedInWpc()

    override suspend fun deleteCustomStatus(statusId: String, replacement: BuiltInStatus): LibraryChange =
        notImplementedInWpc()
}
