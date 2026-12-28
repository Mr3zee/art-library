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
import io.github.mr3zee.artlibrary.api.library.CutStatus
import io.github.mr3zee.artlibrary.api.library.FinishOpinionRequest
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.OldShelf
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.SetCopiesRequest
import io.github.mr3zee.artlibrary.api.library.SetCoverCropsRequest
import io.github.mr3zee.artlibrary.api.library.SetEpisodesRequest
import io.github.mr3zee.artlibrary.api.library.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.shownMinutes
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
 * One wing of the signed-in account.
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
interface LibraryApi : DeliveryApi {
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
     * Adds a stored edition, or a record of the catalog. On a shelf, the item gets the status [BuiltInStatus.NOT_STARTED]. One that
     * the account has, also in the crate, fails with [ApiErrorCode.ALREADY_IN_LIBRARY].
     *
     * @param recordId the ID of the edition
     * @param edition only for a game: the copy whose case is on the shelf
     */
    suspend fun addItem(recordId: String, target: ItemTarget, edition: GameCopy? = null): AddItemResponse

    /**
     * Moves an item. From the cart to a shelf, the status becomes [BuiltInStatus.NOT_STARTED]. From a shelf to
     * the cart, the item loses its status. An item with reads, an opinion, episodes that the user saw, or an own total of the hours can't move
     * to the cart ([ApiErrorCode.ITEM_HAS_READS]).
     *
     * The move also takes an item out of the crate. With [CratedBook.from] as the target, it returns to its old place. The item keeps its
     * status on a shelf, and it gets [BuiltInStatus.NOT_STARTED] without one.
     *
     * [ItemTarget.pose] turns the item: it stands, it lies, or its front cover is to the reader. When the item of a stack isn't beside the target any
     * more, the call fails with [ApiErrorCode.SHELF_CHANGED].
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

    /**
     * Deletes an item from the cart at once, for example a copy that the user takes back. Fails with [ApiErrorCode.ITEM_NOT_NEW] for an item on a
     * shelf or in the crate, and for an item with a read, an opinion, private notes, a crossed-out line, or progress, also of a season. These items go with [putInCrate].
     */
    suspend fun removeItem(itemId: String): LibraryChange

    /** Fails with [ApiErrorCode.ITEM_NOT_IN_LIBRARY] for an item on the cart. */
    suspend fun setStatus(itemId: String, status: StatusRef): LibraryChange

    /** @param format `null` deletes the format */
    suspend fun setFormat(itemId: String, format: BookFormat?): LibraryChange

    /**
     * Sets the rating and the review of a book that the user didn't finish. Without both, it crosses the opinion out. The reads and
     * the status stay. Fails with [ApiErrorCode.ITEM_NOT_IN_LIBRARY] for an item on the cart.
     *
     * @param season the card of one season of a series. `null`: the card of the item. The same for [setPrivateNotes] and [addRead].
     */
    suspend fun setOpinion(itemId: String, request: OpinionRequest, season: Int? = null): LibraryChange

    /** Sets the notes that only the owner gets, also for an item on the cart. A blank text or `null` crosses them out. */
    suspend fun setPrivateNotes(itemId: String, request: PrivateNotesRequest, season: Int? = null): LibraryChange

    /**
     * Adds a read. The status [BuiltInStatus.NOT_STARTED] or [BuiltInStatus.IN_PROGRESS] becomes
     * [BuiltInStatus.FINISHED]. A read of one season doesn't change the status. Fails with [ApiErrorCode.ITEM_NOT_IN_LIBRARY] for an item on the cart.
     */
    suspend fun addRead(itemId: String, request: ReadRequest, season: Int? = null): AddReadResponse

    /**
     * Adds a read as [addRead], and takes the opinion of the same card away in the same step. The opinion leaves no crossed-out line, except when it
     * isn't the one that the user saw. Fails with [ApiErrorCode.CROSSED_OUT_LIMIT] when the card has no space for that line.
     */
    suspend fun finishOpinion(itemId: String, request: FinishOpinionRequest, season: Int? = null): AddReadResponse

    /** Replaces all values. The status of the item stays, and so does the season of the read. */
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

    /**
     * Punches episodes of a season, or takes punches back. The status stays, also with the last episode. [ApiErrorCode.ITEM_CHANGED] means that
     * the server has another number than the one that the user saw. The same code for [setTotalMinutes] and [setCopies].
     *
     * The server doesn't know how many episodes a season has, so the client compares the number with the record.
     */
    suspend fun setEpisodesSeen(itemId: String, season: Int, request: SetEpisodesRequest): LibraryChange

    /** Writes the total of the hours of a game. See [LibraryItem.shownMinutes]. */
    suspend fun setTotalMinutes(itemId: String, request: SetTotalMinutesRequest): LibraryChange

    /** Replaces the copy on the shelf and the stamps, also for an item on the cart. */
    suspend fun setCopies(itemId: String, request: SetCopiesRequest): LibraryChange

    /** Sets the parts of the cover that a standing and a lying item show, also for an item on the cart. */
    suspend fun setCoverCrops(itemId: String, request: SetCoverCropsRequest): LibraryChange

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
     *
     * The label of a shelf that had books goes to the ring, [Library.oldShelves].
     *
     * @param expectedOldShelfIds all labels that the client knows on the ring. With other ones, a shelf with books fails with
     * [ApiErrorCode.OLD_SHELVES_CHANGED]. With 10 labels, it fails with [ApiErrorCode.OLD_SHELF_LIMIT].
     */
    suspend fun deleteShelf(shelfId: String, moveItemsToShelfId: String? = null, expectedOldShelfIds: List<String> = emptyList()): LibraryChange

    /**
     * Brings the order back that the user made by hand, from before the first tidy-up. [ApiErrorCode.SHELF_CHANGED] means that the shelf has this
     * order already ([Shelf.handOrder]).
     */
    suspend fun restoreShelfOrder(shelfId: String): LibraryChange

    /**
     * Hangs an old label up again: the shelf comes back with [OldShelf.itemIds]. A book in the crate stays there, and its old place is the shelf
     * again.
     *
     * @param index the position in the bookcase, with the rules of [ItemTarget.index], or `null` for the old place
     * @param expectedOldShelfIds all labels that the client knows on the ring. [ApiErrorCode.OLD_SHELVES_CHANGED] means that the ring has other
     * ones.
     */
    suspend fun restoreShelf(oldShelfId: String, index: Int?, expectedOldShelfIds: List<String>): LibraryChange

    /** Throws an old label away for good. The books stay. See [restoreShelf] for [expectedOldShelfIds]. */
    suspend fun deleteOldShelf(oldShelfId: String, expectedOldShelfIds: List<String>): LibraryChange

    suspend fun createCustomStatus(request: CustomStatusRequest): CreateCustomStatusResponse

    suspend fun updateCustomStatus(statusId: String, request: CustomStatusRequest): LibraryChange

    /**
     * Cuts a status of the user. It goes to [Library.cutStatuses].
     *
     * @param replacement the new status of each item that has the deleted status
     * @param expectedCutStatusIds all cut statuses that the client knows. With other ones, the call fails with
     * [ApiErrorCode.CUT_STATUSES_CHANGED]. With 20 cut statuses, it fails with [ApiErrorCode.CUT_STATUS_LIMIT].
     */
    suspend fun deleteCustomStatus(statusId: String, replacement: BuiltInStatus, expectedCutStatusIds: List<String> = emptyList()): LibraryChange

    /** Sews a cut status on again. [CutStatus.itemIds] get it back. With 20 statuses, it fails with [ApiErrorCode.CUSTOM_STATUS_LIMIT]. */
    suspend fun restoreCustomStatus(cutStatusId: String, expectedCutStatusIds: List<String>): LibraryChange

    /** Throws a cut status away for good. The books keep the status that they have. */
    suspend fun deleteCutStatus(cutStatusId: String, expectedCutStatusIds: List<String>): LibraryChange
}
