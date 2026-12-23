package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.domain.ManualEdition
import io.github.mr3zee.artlibrary.domain.ManualEditionLimits
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.isSameTitle
import io.github.mr3zee.artlibrary.domain.validateManualEdition

sealed interface CopyResult {
    /** The copy is on the cart. Apply [AddItemResponse.change] to the own library. */
    data class Added(val response: AddItemResponse) : CopyResult

    /** Nothing changed. */
    data object AlreadyInLibrary : CopyResult

    /** No public source answered. Nothing changed. The app makes no text copy, because the real edition would be a second book. */
    data object SourceNotAvailable : CopyResult

    /**
     * The catalog has the edition, but the step for the cart failed. Load the own library again, then call
     * [WishlistCopy.putOnCart] with [edition].
     */
    data class NotOnCart(val edition: BookEdition, val error: GatewayException) : CopyResult
}

/**
 * Puts a copy of a friend's book on the own cart (P-047). It uses only the own instance, so the friend doesn't learn it.
 * "Copy to the own wishlist" in `docs/federation.md` has the rules. The copy never has the cover, the status, the
 * format, or the reads of the friend.
 */
class WishlistCopy(private val books: BooksApi, private val library: LibraryApi) {
    /**
     * Fails with a [GatewayException] when a step before the cart fails for another reason than [CopyResult] has.
     *
     * @param ownLibrary the last state of the own library
     */
    suspend fun copy(book: VisitedEdition, ownLibrary: Library): CopyResult {
        if (ownLibrary.editions.any { it.isSameSource(book) || it.isSameText(book) }) return CopyResult.AlreadyInLibrary
        val edition = when (val found = findPublic(book)) {
            is Found.Edition -> found.edition
            Found.NotAvailable -> return CopyResult.SourceNotAvailable
            Found.Nothing -> books.createManual(book.toManual())
        }
        return putOnCart(edition)
    }

    suspend fun putOnCart(edition: BookEdition): CopyResult = try {
        CopyResult.Added(library.addItem(edition.id, ItemTarget(ItemPlace.Cart, index = Int.MAX_VALUE)))
    } catch (e: GatewayException) {
        if (e.error?.code == ApiErrorCode.ALREADY_IN_LIBRARY) CopyResult.AlreadyInLibrary else CopyResult.NotOnCart(edition, e)
    }

    private suspend fun findPublic(book: VisitedEdition): Found {
        // A hostile library can show one book and have the key of another one, so the title must be the same.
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
        if (isSameTitle(edition.title, book.title)) Found.Edition(edition) else Found.Nothing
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

    private companion object {
        /** A malformed key or ISBN of the friend's library means that no public source has the edition. */
        val NOT_FOUND_CODES = setOf(ApiErrorCode.EDITION_NOT_FOUND, ApiErrorCode.INVALID_ISBN, ApiErrorCode.BAD_REQUEST)
    }
}

/** Two books can have one key only when their titles are the same, because the friend's library can have a false key. */
private fun BookEdition.isSameSource(book: VisitedEdition): Boolean =
    source == book.sourceKey?.source && sourceKey == book.sourceKey?.key && isSameTitle(title, book.title)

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
    title = title,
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

private fun <T : Any> T?.ifAccepted(set: ManualEdition.(T) -> ManualEdition): T? = this?.takeIf { isAccepted { set(it) } }

/** Checks one value with the title of an empty edition. */
private fun isAccepted(set: ManualEdition.() -> ManualEdition): Boolean =
    validateManualEdition(ManualEdition(title = "T").set()) is Validation.Valid
