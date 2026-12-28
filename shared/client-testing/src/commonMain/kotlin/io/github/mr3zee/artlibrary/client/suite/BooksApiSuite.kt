package io.github.mr3zee.artlibrary.client.suite

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.api.books.BookBatch
import io.github.mr3zee.artlibrary.api.books.BookBatchResult
import io.github.mr3zee.artlibrary.api.books.BookBatchResultState
import io.github.mr3zee.artlibrary.api.books.BookBatchState
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.domain.BookLimits
import kotlinx.coroutines.delay
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.time.Duration.Companion.milliseconds

/**
 * The rules of editions and covers.
 *
 * The sources of the gateway must have "Fantastic Mr. Fox" (ISBN 9780140328721) and "Matilda" by Roald Dahl, "The
 * Odyssey" by Homer, and no other book of these authors.
 */
abstract class BooksApiSuite : GatewaySuite() {
    /** An image that the gateway accepts, also with zeros after its end. */
    protected abstract val png: ByteArray

    private val gateway by lazy { newGateway() }
    private val books get() = gateway.books

    private fun test(block: suspend () -> Unit) = run {
        gateway.registerReader("reader")
        block()
    }

    @Test
    fun findsBookByIsbn() = test {
        assertEquals("Fantastic Mr. Fox", books.lookup("0-14-032872-6").title)
        assertError(400, ApiErrorCode.INVALID_ISBN) { books.lookup("123") }
        assertError(404, ApiErrorCode.EDITION_NOT_FOUND) { books.lookup("9780306406157") }
    }

    @Test
    fun searchesTitleAndAuthor() = test {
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
    fun importsSearchResultOnce() = test {
        val candidate = books.search("matilda").single()
        val edition = books.importBook(ImportBookRequest(candidate.source, candidate.sourceKey))
        assertEquals(edition, books.importBook(ImportBookRequest(candidate.source, candidate.sourceKey)))
        gateway.library.addItem(edition.id, ItemTarget(ItemPlace.Cart, index = 0))
    }

    @Test
    fun rejectsWrongImport() = test {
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
    fun createsManualEdition() = test {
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
    fun manualEditionHasBothFormsOfIsbn() = test {
        // Another edition of the sources has this ISBN. The lookup never returns the manual edition.
        val edition = books.createManual(ManualBookRequest("My fox", isbn13 = "0-14-032872-6"))
        assertEquals("9780140328721" to "0140328726", edition.isbn13 to edition.isbn10)
        assertEquals("Fantastic Mr. Fox", books.lookup("9780140328721").title)
        assertError(400, ApiErrorCode.BAD_REQUEST) { books.createManual(ManualBookRequest("T", isbn13 = "123")) }
    }

    @Test
    fun blankOptionalTextMeansNotSet() = test {
        val blank = ManualBookRequest(
            "T", subtitle = " ", publisher = "", publishDate = " ", language = "", coverKey = "", isbn13 = " ",
        )
        val edition = books.createManual(blank)
        assertEquals(books.createManual(ManualBookRequest("T")).copy(id = edition.id, sourceKey = edition.id), edition)
    }

    @Test
    fun updatesManualEditionInTheLibrary() = test {
        val edition = books.createManual(ManualBookRequest("Old", publisher = "P"))
        val itemId = gateway.library.addItem(edition.id, ItemTarget(ItemPlace.Cart, index = 0)).itemId

        val before = gateway.library.getLibrary().revision
        val changed = books.updateManual(edition.id, ManualBookRequest("New"))
        assertEquals(edition.copy(title = "New", publisher = null), changed)
        val after = gateway.library.getLibrary()
        assertEquals(edition.id, after.items.single { it.id == itemId }.recordId)
        assertEquals(changed, after.editions.single { it.id == edition.id })
        // The edition isn't a part of the library data.
        assertEquals(before, after.revision)
    }

    @Test
    fun onlyCreatorUpdatesManualEdition() = test {
        val edition = books.createManual(ManualBookRequest("T"))
        val imported = books.lookup("9780140328721")
        assertError(403, ApiErrorCode.FORBIDDEN, ApiErrorReason.OTHER_CREATOR) { books.updateManual(imported.id, ManualBookRequest("T")) }
        assertError(404, ApiErrorCode.EDITION_NOT_FOUND) { books.updateManual("x", ManualBookRequest("T")) }

        gateway.registerReader("ann")
        assertError(403, ApiErrorCode.FORBIDDEN, ApiErrorReason.OTHER_CREATOR) { books.updateManual(edition.id, ManualBookRequest("T")) }
    }

    @Test
    fun checksCover() = test {
        assertEquals(books.uploadCover(png, "image/png"), books.uploadCover(png.copyOf(), "image/png"))
        assertError(415, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE, ApiErrorReason.COVER_WRONG_TYPE) { books.uploadCover(png, "image/gif") }
        assertError(400, ApiErrorCode.INVALID_COVER, ApiErrorReason.COVER_NOT_READABLE) { books.uploadCover(png, "image/jpeg") }
        assertError(400, ApiErrorCode.INVALID_COVER, ApiErrorReason.COVER_EMPTY) { books.uploadCover(byteArrayOf(), "image/png") }
        assertError(413, ApiErrorCode.PAYLOAD_TOO_LARGE, ApiErrorReason.COVER_TOO_LARGE, ApiErrorValues(max = 2)) {
            books.uploadCover(png.copyOf(BookLimits.COVER_MAX_BYTES + 1), "image/png")
        }
        books.uploadCover(png.copyOf(BookLimits.COVER_MAX_BYTES), "image/png")
    }

    private suspend fun finish(batch: BookBatch): BookBatch {
        var current = batch
        // The real services work in the background.
        while (current.state == BookBatchState.RUNNING) {
            delay(50.milliseconds)
            current = books.getBatch(batch.id)
        }
        return current
    }

    @Test
    fun findsManyBooksByIsbn() = test {
        val batch = finish(books.startBatch(listOf("0-14-032872-6", "9780306406157", "978-0-14-032872-1")))
        assertEquals(BookBatchState.FINISHED, batch.state)
        val (fox, unknown) = batch.results
        assertEquals(2, batch.results.size)
        assertEquals("9780140328721" to BookBatchResultState.FOUND, fox.isbn13 to fox.state)
        assertEquals(BookBatchResult("9780306406157", BookBatchResultState.NOT_FOUND), unknown)
        assertEquals(fox.edition?.id, books.lookup("9780140328721").id)
        gateway.library.addItem(checkNotNull(fox.edition).id, ItemTarget(ItemPlace.Cart, index = 0))

        // The server has the edition now.
        val second = books.startBatch(listOf("9780140328721"))
        assertEquals(BookBatchState.FINISHED to "Fantastic Mr. Fox", second.state to second.results.single().edition?.title)
        assertEquals(BookBatchState.FINISHED, books.cancelBatch(second.id).state)
    }

    @Test
    fun startsOneBatchForEachKey() = test {
        val isbns = listOf("9780140328721", "9780306406157")
        val batch = books.startBatch(isbns, key = "first")
        assertEquals(batch.id, books.startBatch(isbns, key = "first").id)
        // The server doesn't compare the lists.
        assertEquals(batch.id, books.startBatch(isbns.take(1), key = "first").id)
        val other = books.startBatch(isbns, key = "second")
        finish(batch)
        finish(other)
        assertEquals(listOf(other.id, batch.id), books.listBatches().map { it.id })
        val summary = books.listBatches().last()
        assertEquals(BookBatchState.FINISHED, summary.state)
        assertEquals(2 to 0, summary.resultCount to summary.pendingCount)
        assertEquals(batch.id, books.startBatch(isbns, key = "first").id)

        gateway.registerReader("ann")
        assertEquals(emptyList(), books.listBatches())
        assertNotEquals(batch.id, books.startBatch(isbns, key = "first").id)
        assertError(400, ApiErrorCode.BAD_REQUEST) { books.startBatch(isbns, key = "a b") }
    }

    @Test
    fun batchReturnsOnlyChangesAfterCursor() = test {
        val isbns = listOf("9780306406157", "9780140328721")
        var batch = books.startBatch(isbns)
        val results = batch.results.associateBy { it.isbn13 }.toMutableMap()
        // The covers come after the editions.
        while (!batch.coversSettled) {
            delay(50.milliseconds)
            batch = books.getBatch(batch.id, batch.cursor)
            for (result in batch.results) results[result.isbn13] = result
        }
        assertEquals(BookBatchState.FINISHED, batch.state)
        val complete = books.getBatch(batch.id)
        assertEquals(complete.results, isbns.map { results[it] })
        assertEquals(emptyList(), books.getBatch(batch.id, complete.cursor).results)
        assertEquals(complete, books.getBatch(batch.id, cursor = "unknown"))
    }

    @Test
    fun rejectsWrongBatch() = test {
        assertError(400, ApiErrorCode.INVALID_ISBN) { books.startBatch(listOf("9780140328721", "123")) }
        assertError(400, ApiErrorCode.BAD_REQUEST) { books.startBatch(emptyList()) }
        assertError(400, ApiErrorCode.BAD_REQUEST) {
            books.startBatch(List(BookLimits.BATCH_MAX_ISBNS + 1) { "9780140328721" })
        }
        assertError(404, ApiErrorCode.NOT_FOUND) { books.getBatch("x") }
        assertError(404, ApiErrorCode.NOT_FOUND) { books.cancelBatch("x") }
    }

    @Test
    fun batchBelongsToAccount() = test {
        val batch = books.startBatch(listOf("9780140328721"))
        gateway.registerReader("ann")
        assertError(404, ApiErrorCode.NOT_FOUND) { books.getBatch(batch.id) }
        assertError(404, ApiErrorCode.NOT_FOUND) { books.cancelBatch(batch.id) }
    }
}
