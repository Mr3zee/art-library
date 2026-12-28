package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.friends.VisitedCover
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedSourceKey
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.memory.seedOtherBooks
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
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
        visits: VisitApi = NoVisits,
    ): CopyResult = WishlistCopy(books, library, visits).copy("friend", VisitedItem("item", edition), gateway.library.getLibrary())

    /** Fails the test when a copy without a cover asks for one. */
    private object NoVisits : VisitApi {
        override suspend fun firstPage(friendId: String, wing: Wing, knownVersion: String?) = error("No visit.")
        override suspend fun nextPage(friendId: String, wing: Wing, page: String) = error("No visit.")
        override suspend fun copyCover(friendId: String, itemId: String): RecordCover = error("No cover.")
    }

    private fun covers(copy: suspend () -> RecordCover) = object : VisitApi by NoVisits {
        override suspend fun copyCover(friendId: String, itemId: String): RecordCover {
            assertEquals("friend" to "item", friendId to itemId)
            return copy()
        }
    }

    private val cover = VisitedCover(2, 3, listOf("#112233"), "small", "medium", "large")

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

    /** Two books can have one title. */
    @Test
    fun comparesTheAuthors() = runTest {
        val other = assertCopied(BookSource.MANUAL, visited.copy(authors = listOf("Somebody Else")))
        assertEquals(listOf("Somebody Else"), other.authors)
        assertCopied(BookSource.OPEN_LIBRARY, visited.copy(authors = listOf(book.author.substringAfterLast(' '))))
        // The own library has the public edition now, and the friend shows another book with its key.
        assertCopied(BookSource.MANUAL, visited.copy(authors = listOf("A Third Person")))
        assertEquals(CopyResult.AlreadyInLibrary, copy(visited))
    }

    /** The app finds the book by its data, or only after the catalog has its edition. */
    @Test
    fun doesNotCopyABookThatIsInTheCrate() = runTest {
        val own = assertIs<CopyResult.Added>(copy(visited)).response.itemId
        gateway.library.putInCrate(own, emptyList())
        assertEquals(CopyResult.InCrate, copy(visited))
        val otherKey = visited.copy(sourceKey = null, isbn13 = book.isbn13)
        assertEquals(CopyResult.InCrate, copy(otherKey))
        gateway.library.emptyCrate(listOf(own))
        assertIs<CopyResult.Added>(copy(visited))
    }

    /** 300 characters with two UTF-16 units each. */
    @Test
    fun cutsALongTitle() = runTest {
        val long = VisitedEdition(title = "a" + "\uD83D\uDCD6".repeat(300))
        val added = assertIs<CopyResult.Added>(copy(long)).response.change.editions.single()
        assertEquals("a" + "\uD83D\uDCD6".repeat(249), added.title)
        assertEquals(CopyResult.AlreadyInLibrary, copy(long))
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

    /** The own instance doesn't use Google Books. The ISBN can still find the book at another source. */
    @Test
    fun aSourceThatTheInstanceDoesNotUseIsNoFailure() = runTest {
        val books = object : BooksApi by gateway.books {
            override suspend fun importBook(request: ImportBookRequest): BookEdition =
                throw GatewayException("No source", 409, ApiError(ApiErrorCode.SOURCE_NOT_CONFIGURED, "No source"))
        }
        val google = visited.copy(sourceKey = VisitedSourceKey(BookSource.GOOGLE_BOOKS, "zyTCAlFPjgYC"))
        val manual = google.copy(title = "Only at Google", authors = listOf("Author"), isbn13 = null, pageCount = 200)
        val copy = assertIs<CopyResult.Added>(copy(manual, books)).response.change.editions.single()
        assertEquals(listOf(BookSource.MANUAL, "Only at Google", listOf("Author"), 200), listOf(copy.source, copy.title, copy.authors, copy.pageCount))
        val public = assertIs<CopyResult.Added>(copy(google, books)).response.change.editions.single()
        assertEquals(BookSource.OPEN_LIBRARY, public.source)
    }

    @Test
    fun copiesTheCoverOnlyForAManualEdition() = runTest {
        val own = gateway.books.uploadCover(byteArrayOf(-1, -40, -1), "image/jpeg")
        val added = assertIs<CopyResult.Added>(copy(VisitedEdition("Recipes", cover = cover), visits = covers { own }))
        assertEquals(own to false, added.response.change.editions.single().cover to added.isCoverMissing)
        // The own catalog has the book with its own cover.
        assertIs<CopyResult.Added>(copy(visited.copy(cover = cover)))
    }

    @Test
    fun aFailureOfTheCoverIsNoFailureOfTheCopy() = runTest {
        val failures = listOf(
            404 to ApiErrorCode.NOT_FOUND, 409 to ApiErrorCode.FRIEND_PAUSED, 503 to ApiErrorCode.FRIEND_OFFLINE,
            400 to ApiErrorCode.INVALID_COVER, 429 to ApiErrorCode.TOO_MANY_REQUESTS,
        )
        for ((status, code) in failures) {
            val visits = covers { throw GatewayException("No", status, ApiError(code, "No")) }
            val added = assertIs<CopyResult.Added>(copy(VisitedEdition("Book $code", cover = cover), visits = visits), "$code")
            assertEquals(null to true, added.response.change.editions.single().cover to added.isCoverMissing)
        }
        // The session ended, so the next step can't work either.
        val before = gateway.library.getLibrary()
        val visits = covers { throw GatewayException("No", 401, ApiError(ApiErrorCode.UNAUTHENTICATED, "No")) }
        assertFailsWith<GatewayException> { copy(VisitedEdition("Last book", cover = cover), visits = visits) }
        assertEquals(before, gateway.library.getLibrary())
    }

    /** P-037: the copy is a book of the user. The catalog can find the real edition later, and nothing changes by itself. */
    @Test
    fun theCopyStaysWhenTheCatalogFindsTheBookLater() = runTest {
        val empty = object : BooksApi by gateway.books {
            override suspend fun importBook(request: ImportBookRequest): BookEdition = throw notFound
            override suspend fun lookup(isbn: String): BookEdition = throw notFound
        }
        assertIs<CopyResult.Added>(copy(visited, books = empty))
        val before = gateway.library.getLibrary()
        gateway.books.lookup(book.isbn13)
        assertEquals(CopyResult.AlreadyInLibrary, copy(visited))
        assertEquals(before, gateway.library.getLibrary())
    }

    @Test
    fun repeatsOnlyTheStepForTheCart() = runTest {
        val broken = object : LibraryApi by gateway.library {
            override suspend fun addItem(recordId: String, target: ItemTarget, edition: GameCopy?): AddItemResponse = throw unavailable
        }
        val failed = assertIs<CopyResult.NotPlaced>(copy(visited, library = broken))
        val copy = WishlistCopy(gateway.books, gateway.library, NoVisits)
        assertIs<CopyResult.Added>(copy.place(failed.edition, gateway.library.getLibrary()))
        assertEquals(CopyResult.AlreadyInLibrary, copy.place(failed.edition, gateway.library.getLibrary()))
    }

    private val notFound = GatewayException("No", 404, ApiError(ApiErrorCode.EDITION_NOT_FOUND, "No"))
    private val unavailable = GatewayException("Down", 503, ApiError(ApiErrorCode.SERVICE_UNAVAILABLE, "Down"))
}
