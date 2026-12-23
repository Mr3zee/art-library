package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedSourceKey
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.memory.seedOtherBooks
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

class WishlistCopyTest {
    private val gateway = InMemoryGateway()
    private val book = seedOtherBooks.first()
    private val visited = VisitedEdition(
        title = book.title,
        isbn13 = book.isbn13,
        sourceKey = VisitedSourceKey(BookSource.OPEN_LIBRARY, book.key),
    )

    private suspend fun copy(
        edition: VisitedEdition,
        books: BooksApi = gateway.books,
        library: LibraryApi = gateway.library,
    ): CopyResult = WishlistCopy(books, library).copy(edition, gateway.library.getLibrary())

    private suspend fun assertCopied(source: BookSource, edition: VisitedEdition): BookEdition {
        val added = assertIs<CopyResult.Added>(copy(edition)).response.change.editions.single()
        assertEquals(source, added.source)
        assertEquals(edition.title, added.title)
        return added
    }

    @Test
    fun usesTheKey() = runTest { assertCopied(BookSource.OPEN_LIBRARY, visited.copy(isbn13 = null)) }

    @Test
    fun usesTheIsbnWithoutUsableKey() = runTest {
        assertCopied(BookSource.OPEN_LIBRARY, visited.copy(sourceKey = VisitedSourceKey(BookSource.UNKNOWN, "x")))
    }

    @Test
    fun usesTheIsbnWhenTheKeyIsUnknown() = runTest {
        assertCopied(BookSource.OPEN_LIBRARY, visited.copy(sourceKey = VisitedSourceKey(BookSource.OPEN_LIBRARY, "OL1M")))
    }

    /** A hostile library shows one book and has the key and the ISBN of another one. */
    @Test
    fun neverCopiesAnotherBookThanTheVisitorSees() = runTest {
        assertCopied(BookSource.MANUAL, visited.copy(title = "What the visitor sees"))
        val malformed = VisitedSourceKey(BookSource.OPEN_LIBRARY, "../x")
        assertCopied(BookSource.MANUAL, VisitedEdition("Another book", sourceKey = malformed))
    }

    /** The limits between instances are wider than the own limits, and a hostile library can send any value. */
    @Test
    fun omitsValuesThatTheOwnRulesReject() = runTest {
        val book = VisitedEdition(
            title = "Large book",
            authors = listOf("Author", "a".repeat(201)),
            publisher = "Publisher",
            publishDate = "in spring",
            pageCount = 30_000,
            language = "English",
            heightMm = 0,
            widthMm = 120,
            isbn13 = "9780441172710",
        )
        val copy = assertCopied(BookSource.MANUAL, book)
        assertEquals(listOf("Author"), copy.authors)
        assertEquals("Publisher" to 120, copy.publisher to copy.widthMm)
        assertEquals(listOf(null, null, null, null, null), listOf(copy.publishDate, copy.pageCount, copy.language, copy.heightMm, copy.isbn13))
        assertEquals(CopyResult.AlreadyInLibrary, copy(book))
    }

    @Test
    fun makesNoTextCopyWhileTheSourceIsDown() = runTest {
        val down = object : BooksApi by gateway.books {
            override suspend fun importBook(request: ImportBookRequest): BookEdition = throw unavailable
            override suspend fun lookup(isbn: String): BookEdition = throw unavailable
        }
        val before = gateway.library.getLibrary()
        assertEquals(CopyResult.SourceNotAvailable, copy(visited, books = down))
        assertEquals(CopyResult.SourceNotAvailable, copy(visited.copy(isbn13 = null), books = down))
        assertEquals(before, gateway.library.getLibrary())
    }

    @Test
    fun repeatsOnlyTheStepForTheCart() = runTest {
        val broken = object : LibraryApi by gateway.library {
            override suspend fun addItem(editionId: String, target: ItemTarget): AddItemResponse = throw unavailable
        }
        val failed = assertIs<CopyResult.NotOnCart>(copy(visited, library = broken))
        val copy = WishlistCopy(gateway.books, gateway.library)
        assertIs<CopyResult.Added>(copy.putOnCart(failed.edition))
        assertEquals(CopyResult.AlreadyInLibrary, copy.putOnCart(failed.edition))
    }

    private val unavailable = GatewayException("Down", 503, ApiError(ApiErrorCode.SERVICE_UNAVAILABLE, "Down"))
}
