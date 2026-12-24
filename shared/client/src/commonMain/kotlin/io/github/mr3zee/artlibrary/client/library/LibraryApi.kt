package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.AddReadResponse
import io.github.mr3zee.artlibrary.api.library.ApplyResult
import io.github.mr3zee.artlibrary.api.library.CratedBook
import io.github.mr3zee.artlibrary.api.library.CreateCustomStatusResponse
import io.github.mr3zee.artlibrary.api.library.CreateShelfResponse
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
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
     * the account has, also in the crate, fails with [ApiErrorCode.ALREADY_IN_LIBRARY].
     *
     * @param recordId the ID of the edition
     */
    suspend fun addItem(recordId: String, target: ItemTarget): AddItemResponse

    /**
     * Moves an item. From the cart to a shelf, the status becomes [BuiltInStatus.UNREAD]. From a shelf to
     * the cart, the item loses its status. An item with reads or an opinion can't move to the cart
     * ([ApiErrorCode.ITEM_HAS_READS]).
     *
     * The move also takes an item out of the crate. With [CratedBook.from] as the target, it returns to its old place. The item keeps its
     * status on a shelf, and it gets [BuiltInStatus.UNREAD] without one.
     */
    suspend fun moveItem(itemId: String, target: ItemTarget): LibraryChange

    /**
     * Puts an item from a shelf or from the cart into the crate. Then the item is out of the library, also for friends, but it keeps
     * everything. Until the item leaves the crate, [moveItem] and [emptyCrate] are the only calls that accept it. The others fail with
     * [ApiErrorCode.ITEM_NOT_IN_LIBRARY].
     *
     * The server doesn't know the size of a book, so the client checks the space ([CrateShape]).
     *
     * @param expectedCrateIds all items that the client knows in the crate. [ApiErrorCode.CRATE_CHANGED] means that the crate has other
     * items, or that it has this item already.
     */
    suspend fun putInCrate(itemId: String, expectedCrateIds: List<String>): LibraryChange

    /**
     * Deletes these items of the crate for good, with their reads, private notes, and crossed-out lines. When one of them isn't in the crate, the call fails with
     * [ApiErrorCode.CRATE_CHANGED] and deletes nothing.
     *
     * @param itemIds at least one item that the user saw in the crate
     */
    suspend fun emptyCrate(itemIds: List<String>): LibraryChange

    /** Deletes an item with its reads and its private notes. */
    suspend fun removeItem(itemId: String): LibraryChange

    /** Fails with [ApiErrorCode.ITEM_NOT_IN_LIBRARY] for an item on the cart. */
    suspend fun setStatus(itemId: String, status: StatusRef): LibraryChange

    /** @param format `null` deletes the format */
    suspend fun setFormat(itemId: String, format: BookFormat?): LibraryChange

    /**
     * Sets the rating and the review of a book that the user didn't finish. Without both, it crosses the opinion out. The reads and
     * the status stay. Fails with [ApiErrorCode.ITEM_NOT_IN_LIBRARY] for an item on the cart.
     */
    suspend fun setOpinion(itemId: String, request: OpinionRequest): LibraryChange

    /** Sets the notes that only the owner gets, also for an item on the cart. A blank text or `null` crosses them out. */
    suspend fun setPrivateNotes(itemId: String, request: PrivateNotesRequest): LibraryChange

    /**
     * Adds a read. The status [BuiltInStatus.UNREAD] or [BuiltInStatus.READING] becomes
     * [BuiltInStatus.READ]. Fails with [ApiErrorCode.ITEM_NOT_IN_LIBRARY] for an item on the cart.
     */
    suspend fun addRead(itemId: String, request: ReadRequest): AddReadResponse

    /** Replaces the date, the rating, and the review. The status of the item stays. */
    suspend fun updateRead(readId: String, request: UpdateReadRequest): LibraryChange

    /**
     * Crosses out a read. The status of the item stays. This call, [updateRead], [setOpinion], and [setPrivateNotes] fail with
     * [ApiErrorCode.CROSSED_OUT_LIMIT] when they need one more [CrossedOutLine] than a book can have. Then nothing changes.
     */
    suspend fun crossOutRead(readId: String): LibraryChange

    /**
     * Writes a crossed-out line again. A read returns to its place on the card with a new ID. An opinion or private notes that the item has now
     * become a crossed-out line. The status stays. Fails with [ApiErrorCode.ITEM_NOT_IN_LIBRARY] for an item on the cart, except for private notes.
     */
    suspend fun restoreLine(lineId: String): LibraryChange

    /** Deletes a crossed-out line for good. */
    suspend fun rubOutLine(lineId: String): LibraryChange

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
     * without [moveItemsToShelfId], fail with [ApiErrorCode.SHELF_NOT_DELETABLE]. The books in the crate that were on the shelf return to the
     * end of the other shelf, or they have no old place any more.
     */
    suspend fun deleteShelf(shelfId: String, moveItemsToShelfId: String? = null): LibraryChange

    suspend fun createCustomStatus(request: CustomStatusRequest): CreateCustomStatusResponse

    suspend fun updateCustomStatus(statusId: String, request: CustomStatusRequest): LibraryChange

    /** @param replacement the new status of each item that has the deleted status */
    suspend fun deleteCustomStatus(statusId: String, replacement: BuiltInStatus): LibraryChange
}
