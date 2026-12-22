package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.Validation
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

/** The rules of editions and covers. The catalog service has the same rules. */
class MemoryBooksApiTest {
    private val gateway = InMemoryGateway()
    private val books = gateway.books

    private val png = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)

    @Test
    fun seedBooksAreValid() {
        val all = seedLibraryBooks + seedOtherBooks
        assertEquals(all.size, all.distinctBy { it.isbn13 }.size)
        assertEquals(all.size, all.distinctBy { it.key }.size)
        for (book in all) {
            assertIs<IsbnParseResult.Valid>(Isbn13.parse(book.isbn13), book.title)
            assertTrue(book.colors.isNotEmpty(), book.title)
            for (color in book.colors) assertIs<Validation.Valid<RgbColor>>(RgbColor.parse(color), book.title)
        }
    }

    @Test
    fun findsBookByIsbn() = runTest {
        assertEquals("Fantastic Mr. Fox", books.lookup("0-14-032872-6").title)
        assertError(400, ApiErrorCode.INVALID_ISBN) { books.lookup("123") }
        assertError(404, ApiErrorCode.EDITION_NOT_FOUND) { books.lookup("9780306406157") }
    }

    @Test
    fun searchesTitleAndAuthor() = runTest {
        assertEquals(setOf("Fantastic Mr. Fox", "Matilda"), books.search(" roald DAHL ").map { it.title }.toSet())
        assertEquals("The Odyssey", books.search("homer odyssey").single().title)
        assertEquals(1, books.search("dahl", limit = 1).size)
        assertEquals(emptyList(), books.search("no such book"))
        assertError(400, ApiErrorCode.BAD_REQUEST) { books.search(" ") }
        for (limit in listOf(0, BookLimits.SEARCH_MAX_RESULTS + 1)) {
            assertError(400, ApiErrorCode.BAD_REQUEST) { books.search("dahl", limit) }
        }
    }

    @Test
    fun searchStoresNothing() = runTest {
        val candidate = books.search("matilda").single()
        val target = ItemTarget(ItemPlace.Cart, index = 0)
        assertError(404, ApiErrorCode.EDITION_NOT_FOUND) {
            gateway.library.addItem("edition-${candidate.isbn13}", target)
        }

        val edition = books.importBook(ImportBookRequest(candidate.source, candidate.sourceKey))
        assertEquals(edition, books.importBook(ImportBookRequest(candidate.source, candidate.sourceKey)))
        gateway.library.addItem(edition.id, target)
    }

    @Test
    fun rejectsWrongImport() = runTest {
        assertError(400, ApiErrorCode.BAD_REQUEST) { books.importBook(ImportBookRequest(BookSource.MANUAL, "1")) }
        for (key in listOf("", "OL1W")) {
            assertError(400, ApiErrorCode.BAD_REQUEST) { books.importBook(ImportBookRequest(BookSource.OPEN_LIBRARY, key)) }
        }
        assertError(400, ApiErrorCode.BAD_REQUEST) { books.importBook(ImportBookRequest(BookSource.GOOGLE_BOOKS, "a b")) }
        assertError(404, ApiErrorCode.EDITION_NOT_FOUND) {
            books.importBook(ImportBookRequest(BookSource.GOOGLE_BOOKS, "OL32765147M"))
        }
    }

    @Test
    fun createsManualEdition() = runTest {
        val cover = books.uploadCover(png, "image/png")
        val request = ManualBookRequest(" My book ", authors = listOf("Me", " "), publishDate = "2020-05", coverKey = cover.key)
        val edition = books.createManual(request)
        assertEquals("My book", edition.title)
        assertEquals(listOf("Me"), edition.authors)
        assertEquals(BookSource.MANUAL, edition.source)
        assertEquals(cover, edition.cover)
        assertNotEquals(edition.id, books.createManual(request).id)

        assertError(400, ApiErrorCode.BAD_REQUEST) { books.createManual(ManualBookRequest(" ")) }
        assertError(409, ApiErrorCode.COVER_NOT_FOUND) { books.createManual(ManualBookRequest("T", coverKey = "x")) }
    }

    @Test
    fun manualEditionHasBothFormsOfIsbn() = runTest {
        // Another edition of the sources has this ISBN. The lookup never returns the manual edition.
        val edition = books.createManual(ManualBookRequest("My fox", isbn13 = "0-14-032872-6"))
        assertEquals("9780140328721" to "0140328726", edition.isbn13 to edition.isbn10)
        assertEquals("Fantastic Mr. Fox", books.lookup("9780140328721").title)
        assertError(400, ApiErrorCode.BAD_REQUEST) { books.createManual(ManualBookRequest("T", isbn13 = "123")) }
    }

    @Test
    fun blankOptionalTextMeansNotSet() = runTest {
        val blank = ManualBookRequest(
            "T", subtitle = " ", publisher = "", publishDate = " ", language = "", coverKey = "", isbn13 = " ",
        )
        val edition = books.createManual(blank)
        assertEquals(books.createManual(ManualBookRequest("T")).copy(id = edition.id, sourceKey = edition.id), edition)
    }

    @Test
    fun updatesManualEditionInTheLibrary() = runTest {
        val edition = books.createManual(ManualBookRequest("Old", publisher = "P"))
        val itemId = gateway.library.addItem(edition.id, ItemTarget(ItemPlace.Cart, index = 0)).itemId

        val before = gateway.library.getLibrary().revision
        val changed = books.updateManual(edition.id, ManualBookRequest("New"))
        assertEquals(edition.copy(title = "New", publisher = null), changed)
        val after = gateway.library.getLibrary()
        assertEquals(edition.id, after.items.single { it.id == itemId }.editionId)
        assertEquals(changed, after.editions.single { it.id == edition.id })
        // The edition isn't a part of the library data.
        assertEquals(before, after.revision)
    }

    @Test
    fun onlyCreatorUpdatesManualEdition() = runTest {
        val edition = books.createManual(ManualBookRequest("T"))
        val imported = books.lookup("9780140328721")
        assertError(403, ApiErrorCode.FORBIDDEN) { books.updateManual(imported.id, ManualBookRequest("T")) }
        assertError(404, ApiErrorCode.EDITION_NOT_FOUND) { books.updateManual("x", ManualBookRequest("T")) }

        gateway.auth.register(RegisterRequest("ann", "correct horse", "Ann"))
        assertError(403, ApiErrorCode.FORBIDDEN) { books.updateManual(edition.id, ManualBookRequest("T")) }
    }

    @Test
    fun checksCover() = runTest {
        assertEquals(books.uploadCover(png, "image/png"), books.uploadCover(png.copyOf(), "image/png"))
        assertError(415, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE) { books.uploadCover(png, "image/gif") }
        assertError(400, ApiErrorCode.INVALID_COVER) { books.uploadCover(png, "image/jpeg") }
        assertError(400, ApiErrorCode.INVALID_COVER) { books.uploadCover(byteArrayOf(), "image/png") }
        assertError(413, ApiErrorCode.PAYLOAD_TOO_LARGE) {
            books.uploadCover(png.copyOf(BookLimits.COVER_MAX_BYTES + 1), "image/png")
        }
        books.uploadCover(png.copyOf(BookLimits.COVER_MAX_BYTES), "image/png")
    }
}
