package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.client.suite.BooksApiSuite
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.Validation
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

class MemoryBooksApiTest : BooksApiSuite() {
    override val png = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)

    override fun newGateway(mode: RegistrationMode) =
        InMemoryGateway(MemorySeed.EMPTY, registrationMode = mode, clock = clock)

    override fun run(test: suspend () -> Unit) = runTest { test() }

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
