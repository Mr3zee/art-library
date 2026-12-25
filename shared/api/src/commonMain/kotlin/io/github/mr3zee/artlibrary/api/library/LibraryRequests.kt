package io.github.mr3zee.artlibrary.api.library

import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import kotlinx.serialization.Serializable

/**
 * The place of an item after a request.
 *
 * @property index the position in the list after the request, from 0. For a move inside one list, it
 * refers to the list without the item. An index after the end of the list means the end of the list.
 */
@Serializable
data class ItemTarget(val place: ItemPlace, val index: Int)

/**
 * The body of `POST /api/v1/library/items?wing=BOOKS`.
 *
 * @property recordId for the books, the ID of an edition in the catalog. For another wing, the ID of a record of one of its kinds.
 */
@Serializable
data class AddItemRequest(val recordId: String, val target: ItemTarget)

@Serializable
data class AddItemResponse(val itemId: String, val change: LibraryChange)

/** The body of `PUT /api/v1/library/items/{itemId}/place`. */
@Serializable
data class MoveItemRequest(val target: ItemTarget)

/**
 * The body of `POST /api/v1/library/crate/items`.
 *
 * @property expectedCrateIds all items that the client knows in the crate, in any order, without the new one. The client checks the space with
 * them.
 */
@Serializable
data class PutInCrateRequest(val itemId: String, val expectedCrateIds: List<String>)

/**
 * The body of `POST /api/v1/library/crate/empty`. The server deletes exactly these items, or none.
 *
 * @property itemIds at least one item that the user saw in the crate
 */
@Serializable
data class EmptyCrateRequest(val itemIds: List<String>)

/** The body of `PUT /api/v1/library/items/{itemId}/status`. */
@Serializable
data class SetStatusRequest(val status: StatusRef)

/**
 * The body of `PUT /api/v1/library/items/{itemId}/format`.
 *
 * @property format `null` deletes the format. The property has no default, so a body without it is an error.
 */
@Serializable
data class SetFormatRequest(val format: BookFormat?)

/** The body of `POST /api/v1/library/items/{itemId}/reads`, and the values of a read in [UpdateReadRequest]. */
@Serializable
data class ReadRequest(
    /** `2015`, `2015-03`, or `2015-03-14`. `null`: the user doesn't know the date. */
    val date: String? = null,
    /** 4 to 40: the rating times 4. */
    val ratingQuarters: Int? = null,
    /** At most 10,000 characters. A blank review becomes `null`. */
    val review: String? = null,
)

/**
 * The body of `PUT /api/v1/library/reads/{readId}`.
 *
 * @property shown the values that the user saw before the change. When the server has other values, they stay as a [CrossedOutLine].
 */
@Serializable
data class UpdateReadRequest(val content: ReadRequest, val shown: ReadRequest)

/** The body of `PUT /api/v1/library/items/{itemId}/opinion`. Without a rating and a review, it crosses the opinion out. */
@Serializable
data class OpinionRequest(
    /** 4 to 40: the rating times 4. */
    val ratingQuarters: Int? = null,
    /** At most 10,000 characters. A blank review becomes `null`. */
    val review: String? = null,
    /** The opinion that the user saw before the change, or `null` for none. When the server has another one, it stays as a [CrossedOutLine]. */
    val shown: Opinion? = null,
)

/**
 * The body of `PUT /api/v1/library/items/{itemId}/private-notes`.
 *
 * @property text at most 10,000 characters. `null` or a blank text crosses the notes out. The property has no default, so a body without
 * it is an error.
 * @property shown the text that the user saw before the change, or `null` for none. When the server has another text, it stays as a [CrossedOutLine].
 */
@Serializable
data class PrivateNotesRequest(val text: String?, val shown: String? = null)

@Serializable
data class AddReadResponse(val readId: String, val change: LibraryChange)

/**
 * The body of `POST /api/v1/library/shelves?wing=BOOKS`.
 *
 * @property index the position in the bookcase, with the rules of [ItemTarget.index]
 */
@Serializable
data class CreateShelfRequest(val name: String, val index: Int)

@Serializable
data class CreateShelfResponse(val shelfId: String, val change: LibraryChange)

/** The body of `PUT /api/v1/library/shelves/{shelfId}/name`. */
@Serializable
data class RenameShelfRequest(val name: String)

/**
 * The body of `PUT /api/v1/library/shelves/{shelfId}/index`.
 *
 * @property index the position in the bookcase, with the rules of [ItemTarget.index]
 */
@Serializable
data class MoveShelfRequest(val index: Int)

/** The body of `PUT /api/v1/library/shelves/{shelfId}/items`: all items of the shelf in the new order. */
@Serializable
data class ReorderShelfRequest(val itemIds: List<String>)

/**
 * The body of `POST /api/v1/library/shelves/{shelfId}/remove`.
 *
 * @property moveItemsTo the shelf that gets the books. Necessary for a shelf with books.
 * @property expectedOldShelfIds all labels that the client knows on the ring, in any order
 */
@Serializable
data class DeleteShelfRequest(val moveItemsTo: String? = null, val expectedOldShelfIds: List<String>)

/**
 * The body of `POST /api/v1/library/old-shelves/{oldShelfId}/restore`.
 *
 * @property index the position in the bookcase, with the rules of [ItemTarget.index]. `null`: the old place.
 * @property expectedOldShelfIds all labels that the client knows on the ring, in any order
 */
@Serializable
data class RestoreShelfRequest(val index: Int? = null, val expectedOldShelfIds: List<String>)

/** The body of `POST /api/v1/library/old-shelves/{oldShelfId}/discard`. */
@Serializable
data class DeleteOldShelfRequest(val expectedOldShelfIds: List<String>)

/**
 * The body of `POST /api/v1/library/statuses/{statusId}/cut`.
 *
 * @property replacement the new status of the books that have the deleted one
 * @property expectedCutStatusIds all cut statuses that the client knows, in any order
 */
@Serializable
data class DeleteCustomStatusRequest(val replacement: BuiltInStatus, val expectedCutStatusIds: List<String>)

/** The body of `POST /api/v1/library/cut-statuses/{cutStatusId}/restore` and `POST /api/v1/library/cut-statuses/{cutStatusId}/discard`. */
@Serializable
data class CutStatusRequest(val expectedCutStatusIds: List<String>)

/** The body of `POST /api/v1/library/statuses?wing=BOOKS` and `PUT /api/v1/library/statuses/{statusId}`. */
@Serializable
data class CustomStatusRequest(
    val name: String,
    /** `#rrggbb`. */
    val color: String,
)

@Serializable
data class CreateCustomStatusResponse(val statusId: String, val change: LibraryChange)
