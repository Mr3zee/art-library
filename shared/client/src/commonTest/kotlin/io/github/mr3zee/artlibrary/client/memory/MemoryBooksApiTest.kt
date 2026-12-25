package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.books.BookBatchResultState
import io.github.mr3zee.artlibrary.api.books.BookBatchState
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.suite.BooksApiSuite
import io.github.mr3zee.artlibrary.client.suite.assertError
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.Validation
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.seconds

class MemoryBooksApiTest : BooksApiSuite() {
    override val png = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)

    override fun newGateway(mode: RegistrationMode) =
        InMemoryGateway(MemorySeed.EMPTY, registrationMode = mode, clock = clock)

    override fun run(test: suspend () -> Unit) = runTest { test() }

    @Test
    fun searchStoresNothing() = runTest {
        val gateway = InMemoryGateway()
        val candidate = gateway.books.search("matilda").single()
        val editionId = "edition-${candidate.isbn13}"
        val target = ItemTarget(ItemPlace.Cart, index = 0)
        assertError(404, ApiErrorCode.EDITION_NOT_FOUND) { gateway.library.addItem(editionId, target) }

        val edition = gateway.books.importBook(ImportBookRequest(candidate.source, candidate.sourceKey))
        assertEquals(editionId, edition.id)
        gateway.library.addItem(editionId, target)
    }

    @Test
    fun batchFindsOneBookAfterEachDelay() = runTest {
        val gateway = InMemoryGateway(clock = clock, batchDelay = 1.seconds)
        val isbns = seedOtherBooks.take(3).map { it.isbn13 }
        val batch = gateway.books.startBatch(isbns)
        suspend fun states() = gateway.books.getBatch(batch.id).results.map { it.state }
        assertEquals(List(3) { BookBatchResultState.PENDING }, states())
        clock.advance(1.seconds)
        assertEquals(listOf(BookBatchResultState.FOUND, BookBatchResultState.PENDING, BookBatchResultState.PENDING), states())
        val changes = gateway.books.getBatch(batch.id, batch.cursor)
        assertEquals(isbns.take(1), changes.results.map { it.isbn13 })
        assertEquals(BookBatchState.RUNNING to false, changes.state to changes.coversSettled)
        assertEquals(2, gateway.books.listBatches().single().pendingCount)

        val canceled = gateway.books.cancelBatch(batch.id)
        assertEquals(BookBatchState.CANCELED, canceled.state)
        clock.advance(1.hours)
        assertEquals(canceled, gateway.books.getBatch(batch.id))
        assertEquals(listOf(BookBatchResultState.FOUND, BookBatchResultState.CANCELED, BookBatchResultState.CANCELED), states())

        repeat(4) { gateway.books.startBatch(isbns.drop(1)) }
        assertError(429, ApiErrorCode.TOO_MANY_REQUESTS) { gateway.books.startBatch(isbns.drop(1)) }
        clock.advance(24.hours)
        assertError(404, ApiErrorCode.NOT_FOUND) { gateway.books.getBatch(batch.id) }
    }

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
}
