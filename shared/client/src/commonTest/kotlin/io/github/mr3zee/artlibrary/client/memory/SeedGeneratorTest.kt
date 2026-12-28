package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.library.BookcaseShape
import io.github.mr3zee.artlibrary.client.library.packedTrays
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class SeedGeneratorTest {
    private suspend fun library(books: Int) = InMemoryGateway(generatedBooks = books).library.getLibrary()

    @Test
    fun hasTheRequestedSize() = runTest {
        val library = library(2_000)
        assertEquals(2_000, library.shelves.sumOf { it.itemIds.size })
        assertEquals(150, library.cart.size)
        assertEquals(800, library.shelves.maxOf { it.itemIds.size })
        assertTrue(library.shelves.size > 30)
        assertTrue(library.shelves.count { it.itemIds.isEmpty() } >= 2)
        assertTrue(library.shelves.any { it.itemIds.size == 1 })
    }

    @Test
    fun hasDifficultBooks() = runTest {
        val library = library(2_000)
        val editions = library.editions
        assertTrue(editions.size < library.items.size)
        assertEquals(1, editions.minOf { it.title.length })
        assertTrue(editions.maxOf { it.title.length } > 120)
        assertTrue(editions.any { it.authors.isEmpty() } && editions.any { it.authors.size == 12 })
        assertTrue(editions.any { it.pageCount == 20 } && editions.any { it.pageCount == 1_500 })
        assertTrue(editions.all { it.cover?.coverUrl?.startsWith("data:") != false })
        assertEquals(25, library.items.mapNotNull { it.status }.distinct().size)
        assertTrue(library.items.count { it.status is StatusRef.Custom } > 100)
    }

    /** The gateway stores the books without their editions, but it needs the real thickness of each book. */
    @Test
    fun theWishlistFillsItsTraysWithTheRealThickness() = runTest {
        val library = library(2_000)
        assertEquals(library.packedTrays(BookcaseShape()), library.cartTrays)
    }

    @Test
    fun theLookupFindsMoreBooks() = runTest {
        val gateway = InMemoryGateway(generatedBooks = 10)
        for (number in listOf(0, GENERATED_SOURCE_BOOKS - 1)) {
            val isbn = generatedIsbn(number)
            assertEquals(isbn, gateway.books.lookup(isbn).isbn13)
        }
    }

    @Test
    fun isTheSameEachTime() = runTest {
        assertEquals(library(300), library(300))
        for (books in 1..60) assertEquals(books, library(books).shelves.sumOf { it.itemIds.size })
    }
}
