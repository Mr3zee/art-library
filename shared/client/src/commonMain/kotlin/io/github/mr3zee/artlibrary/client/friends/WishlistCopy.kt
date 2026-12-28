package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.library.BookcaseShape
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.library.newBookFace
import io.github.mr3zee.artlibrary.client.library.withTray
import io.github.mr3zee.artlibrary.domain.ManualEdition
import io.github.mr3zee.artlibrary.domain.ManualEditionLimits
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.canHaveSameAuthor
import io.github.mr3zee.artlibrary.domain.isSameTitle
import io.github.mr3zee.artlibrary.domain.validateManualEdition

sealed interface CopyResult {
    /**
     * The copy is on the cart, or on the shelf that the user chose. Apply [AddItemResponse.change] to the own library.
     *
     * @property isCoverMissing the friend shows a cover, and the copy doesn't have it. The user can add one by hand.
     */
    data class Added(val response: AddItemResponse, val isCoverMissing: Boolean = false) : CopyResult

    /** Nothing changed. */
    data object AlreadyInLibrary : CopyResult

    /** The own book is in the crate, so it isn't in the library. Nothing changed. The user can take it back. */
    data object InCrate : CopyResult

    /**
     * A public source of the own instance didn't answer. Nothing changed. The app makes no copy of the friend's data, because the real edition
     * would be a second book. A source that the own instance doesn't use isn't a reason for this result.
     */
    data object SourceNotAvailable : CopyResult

    /**
     * The catalog has the edition, but the step for the cart or the shelf failed. Load the own library again, then call
     * [WishlistCopy.place] with [edition].
     */
    data class NotPlaced(val edition: BookEdition, val error: GatewayException) : CopyResult
}

/**
 * Puts a copy of a friend's book on the own cart (P-047), or on an own shelf. The own catalog goes first. When it doesn't find the book, the copy is a manual edition
 * of the own account with the text and the cover that the friend shows (P-060). "Copy to the own wishlist" in `docs/federation.md` has the
 * rules. The copy never has the status, the format, or the reads of the friend.
 *
 * The friend doesn't learn about the copy. The instance of the friend sees one more request for a cover, as in a visit.
 */
class WishlistCopy(private val books: BooksApi, private val library: LibraryApi, private val visits: VisitApi) {
    private val shape = BookcaseShape()

    /**
     * Fails with a [GatewayException] when a step before the cart fails for another reason than [CopyResult] has.
     *
     * @param item a book in the room of the friend. A film, a series, or a game has no copy yet.
     * @param ownLibrary the last state of the own library
     * @param target the place of the copy
     */
    suspend fun copy(friendId: String, item: VisitedItem, ownLibrary: Library, target: ItemTarget = END_OF_CART): CopyResult {
        val book = requireNotNull(item.record as? VisitedEdition) { "Only a book has a copy." }
        val own = ownLibrary.editions.filter { it.isSameSource(book) || it.isSameText(book) }
        if (own.isNotEmpty()) return if (own.all(ownLibrary::isInCrate)) CopyResult.InCrate else CopyResult.AlreadyInLibrary
        return when (val found = findPublic(book)) {
            is Found.Edition -> if (ownLibrary.isInCrate(found.edition)) CopyResult.InCrate else place(found.edition, ownLibrary, target)
            Found.NotAvailable -> CopyResult.SourceNotAvailable
            Found.Nothing -> {
                val cover = if (book.cover == null) null else copyCover(friendId, item.id)
                val result = place(books.createManual(book.toManual().copy(coverKey = cover?.key)), ownLibrary, target)
                if (result is CopyResult.Added) result.copy(isCoverMissing = book.cover != null && cover == null) else result
            }
        }
    }

    /** A copy without the cover is better than no copy, so a failure isn't an error. */
    private suspend fun copyCover(friendId: String, itemId: String): RecordCover? = try {
        visits.copyCover(friendId, itemId)
    } catch (e: GatewayException) {
        if (e.status == 401) throw e
        null
    }

    /** @param ownLibrary the last state of the own library */
    suspend fun place(edition: BookEdition, ownLibrary: Library, target: ItemTarget = END_OF_CART): CopyResult = try {
        CopyResult.Added(library.addItem(edition.id, ownLibrary.withTray(target, edition.newBookFace(shape), shape)))
    } catch (e: GatewayException) {
        if (e.error?.code == ApiErrorCode.ALREADY_IN_LIBRARY) CopyResult.AlreadyInLibrary else CopyResult.NotPlaced(edition, e)
    }

    private suspend fun findPublic(book: VisitedEdition): Found {
        // A hostile library can show one book and have the key of another one, so the title and an author must be the same.
        val key = book.sourceKey?.takeIf { it.source == BookSource.OPEN_LIBRARY || it.source == BookSource.GOOGLE_BOOKS }
        val imported = key?.let { find(book) { books.importBook(ImportBookRequest(it.source, it.key)) } } ?: Found.Nothing
        if (imported is Found.Edition) return imported

        val isbn = book.isbn13 ?: return imported
        val byIsbn = find(book) { books.lookup(isbn) }
        // When the source of the key is down, the ISBN didn't prove that the edition isn't public.
        return if (byIsbn == Found.Nothing) imported else byIsbn
    }

    private suspend fun find(book: VisitedEdition, call: suspend () -> BookEdition): Found = try {
        val edition = call()
        if (edition.isSameBook(book)) Found.Edition(edition) else Found.Nothing
    } catch (e: GatewayException) {
        when {
            e.error?.code in NOT_FOUND_CODES -> Found.Nothing
            e.status == 503 || e.status == 504 -> Found.NotAvailable
            else -> throw e
        }
    }

    private sealed interface Found {
        class Edition(val edition: BookEdition) : Found
        data object Nothing : Found
        data object NotAvailable : Found
    }

    companion object {
        val END_OF_CART = ItemTarget(ItemPlace.Cart, index = Int.MAX_VALUE)

        /** A malformed key or ISBN of the friend's library means that no public source of the own instance has the edition. */
        private val NOT_FOUND_CODES = setOf(ApiErrorCode.EDITION_NOT_FOUND, ApiErrorCode.INVALID_ISBN, ApiErrorCode.BAD_REQUEST, ApiErrorCode.SOURCE_NOT_CONFIGURED)
    }
}

internal fun Library.isInCrate(edition: BookEdition): Boolean = crate.any { it.item.recordId == edition.id }

/** The friend's library can have a false key or ISBN. */
private fun BookEdition.isSameBook(book: VisitedEdition): Boolean =
    isSameTitle(title, book.title) && canHaveSameAuthor(authors, book.authors)

private fun BookEdition.isSameSource(book: VisitedEdition): Boolean =
    source == book.sourceKey?.source && sourceKey == book.sourceKey?.key && isSameBook(book)

private fun BookEdition.isSameText(book: VisitedEdition): Boolean {
    // The own edition has only the values that the own rules accept.
    val text = book.toManual()
    return source == BookSource.MANUAL && isSameTitle(title, text.title) && authors == text.authors && isbn13 == text.isbn13
}

/**
 * Omits each optional value that the own rules reject, for example 30,000 pages or an ISBN with a wrong check digit. The
 * limits of the contract between instances are wider, and the visitor can't correct a value of a friend.
 */
private fun VisitedEdition.toManual() = ManualBookRequest(
    // The contract between instances counts code points, and the own rule counts UTF-16 units.
    title = title.cut(ManualEditionLimits.TITLE_MAX_LENGTH),
    subtitle = subtitle.ifAccepted { copy(subtitle = it) },
    authors = authors.map { it.trim() }.filter { it.isNotEmpty() && isAccepted { copy(authors = listOf(it)) } }
        .take(ManualEditionLimits.MAX_AUTHORS),
    publisher = publisher.ifAccepted { copy(publisher = it) },
    publishDate = publishDate.ifAccepted { copy(publishDate = it) },
    pageCount = pageCount.ifAccepted { copy(pageCount = it) },
    language = language.ifAccepted { copy(language = it) },
    heightMm = heightMm.ifAccepted { copy(heightMm = it) },
    widthMm = widthMm.ifAccepted { copy(widthMm = it) },
    thicknessMm = thicknessMm.ifAccepted { copy(thicknessMm = it) },
    isbn13 = isbn13.ifAccepted { copy(isbn13 = it) },
)

/** Keeps a character with two units complete. */
private fun String.cut(maxLength: Int): String =
    if (length <= maxLength) this else take(if (this[maxLength - 1].isHighSurrogate()) maxLength - 1 else maxLength).trimEnd()

private fun <T : Any> T?.ifAccepted(set: ManualEdition.(T) -> ManualEdition): T? = this?.takeIf { isAccepted { set(it) } }

/** Checks one value with the title of an empty edition. */
private fun isAccepted(set: ManualEdition.() -> ManualEdition): Boolean =
    validateManualEdition(ManualEdition(title = "T").set()) is Validation.Valid
