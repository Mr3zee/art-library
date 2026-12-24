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
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.with
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ShelfSort

/** @property tag names exactly this content for [LibraryApi.loadLibrary]. `null` when the server, or a proxy before it, gives no tag. */
data class TaggedLibrary(val library: Library, val tag: String?)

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
    suspend fun getLibrary(): Library = checkNotNull(loadLibrary(known = null)) { "A load without a known library has no answer." }.library

    /**
     * Loads the library only when it isn't the one with the tag [known].
     *
     * The revision can't replace the tag: a new cover and a change of a manual edition keep the revision.
     *
     * @param known [TaggedLibrary.tag] of an earlier answer, or `null` to load the library in any case
     * @return `null` when the library is still the known one
     */
    suspend fun loadLibrary(known: String?): TaggedLibrary?

    /**
     * Adds a stored edition. On a shelf, the item gets the status [BuiltInStatus.UNREAD]. An edition that
     * the account has fails with [ApiErrorCode.ALREADY_IN_LIBRARY].
     */
    suspend fun addItem(editionId: String, target: ItemTarget): AddItemResponse

    /**
     * Moves an item. From the cart to a shelf, the status becomes [BuiltInStatus.UNREAD]. From a shelf to
     * the cart, the item loses its status. An item with reads or an opinion can't move to the cart
     * ([ApiErrorCode.ITEM_HAS_READS]).
     */
    suspend fun moveItem(itemId: String, target: ItemTarget): LibraryChange

    /** Deletes an item with its reads and its private notes. */
    suspend fun removeItem(itemId: String): LibraryChange

    /** Fails with [ApiErrorCode.ITEM_NOT_IN_LIBRARY] for an item on the cart. */
    suspend fun setStatus(itemId: String, status: StatusRef): LibraryChange

    /** @param format `null` deletes the format */
    suspend fun setFormat(itemId: String, format: BookFormat?): LibraryChange

    /**
     * Sets the rating and the review of a book that the user didn't finish. Without both, the item has no opinion after it. The reads and
     * the status stay. Fails with [ApiErrorCode.ITEM_NOT_IN_LIBRARY] for an item on the cart.
     */
    suspend fun setOpinion(itemId: String, request: OpinionRequest): LibraryChange

    /** Sets the notes that only the owner gets, also for an item on the cart. A blank text or `null` deletes them. */
    suspend fun setPrivateNotes(itemId: String, request: PrivateNotesRequest): LibraryChange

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
