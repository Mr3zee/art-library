package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals

class ShelfSortTest {
    private fun book(
        id: String,
        title: String = "T",
        author: String? = "A",
        date: String? = null,
        quarters: Int? = null,
        color: String = "#808080",
    ) = ShelfBook(
        itemId = id,
        title = title,
        authors = listOfNotNull(author),
        latestReadDate = date?.let { PartialDate.parse(it).valueOrNull() },
        latestRating = quarters?.let { Rating.ofQuarters(it).valueOrNull() },
        spineColor = checkNotNull(RgbColor.parse(color).valueOrNull()),
    )

    /** The IDs of [books] show the expected order: `1`, `2`, and so on. */
    private fun assertOrder(sort: ShelfSort, vararg books: ShelfBook) {
        val expected = List(books.size) { "${it + 1}" }
        assertEquals(expected, sort.order(books.reversed()))
        assertEquals(expected, sort.order(books.toList()))
    }

    @Test
    fun sortsByLastNameOfFirstAuthor() = assertOrder(
        ShelfSort.AUTHOR,
        book("1", author = "Douglas Adams"),
        book("2", author = "jane austen", title = "Emma"),
        book("3", author = "Austen, Jane", title = "Persuasion"),
        book("4", author = "Karel Čapek"),
        book("5", author = "Martin Luther King Jr."),
        book("6", author = "Plato"),
        book("7", author = null, title = "Beowulf"),
        book("8", author = " , ", title = "Edda"),
    )

    @Test
    fun findsLastNameWithSuffix() = assertOrder(
        ShelfSort.AUTHOR,
        book("1", author = "James Joyce"),
        book("2", author = "King, Martin Luther, Jr.", title = "A"),
        book("3", author = "Martin Luther King, Jr.", title = "B"),
        book("4", author = "Martin Luther King Jr.", title = "C"),
        book("5", author = "King, Stephen"),
        book("6", author = "Stanisław Lem"),
    )

    @Test
    fun sortsDecomposedAccentsLikeComposedAccents() = assertOrder(
        ShelfSort.TITLE,
        book("1", title = "\u00c9mile", author = "A"),
        book("2", title = "E\u0301mile", author = "B"),
        book("3", title = "Emile", author = "C"),
        book("4", title = "Emma"),
    )

    @Test
    fun sortsByTitleWithoutArticle() = assertOrder(
        ShelfSort.TITLE,
        book("1", title = "A"),
        book("2", title = "Dune", author = "A"),
        book("3", title = "dune", author = "B"),
        book("4", title = "Émile"),
        book("5", title = "The Hobbit"),
        book("6", title = "An Ice Age"),
        book("7", title = "Theory"),
    )

    @Test
    fun sortsByLatestReadFirst() = assertOrder(
        ShelfSort.DATE,
        book("1", date = "2020-01-02"),
        book("2", date = "2020-01", author = "A"),
        book("3", date = "2020-01", author = "B"),
        book("4", date = "2020"),
        book("5", author = "A"),
        book("6", author = "B"),
    )

    @Test
    fun sortsByHighestRatingFirst() = assertOrder(
        ShelfSort.RATING,
        book("1", quarters = 40),
        book("2", quarters = 39),
        book("3", quarters = 36, title = "A"),
        book("4", quarters = 36, title = "B"),
        book("5", quarters = 35),
        book("6", quarters = 34),
        book("7", quarters = 33),
        book("8", quarters = 32),
        book("9", quarters = 4),
        book("10", date = "2020"),
    )

    @Test
    fun sortsByHueAndPutsGrayLast() = assertOrder(
        ShelfSort.COLOR,
        book("1", color = "#c01030"),
        book("2", color = "#c03010"),
        book("3", color = "#c0c010"),
        book("4", color = "#10c010", author = "A"),
        book("5", color = "#10c010", author = "B"),
        book("6", color = "#1010c0"),
        book("7", color = "#c010a0"),
        book("8", color = "#000000"),
        book("9", color = "#ffffff"),
    )

    @Test
    fun keepsOrderOfEqualBooks() {
        for (sort in ShelfSort.entries) {
            assertEquals(listOf("2", "1", "3"), sort.order(listOf(book("2"), book("1"), book("3"))), "$sort")
        }
    }

    @Test
    fun acceptsEmptyShelf() {
        for (sort in ShelfSort.entries) assertEquals(emptyList(), sort.order(emptyList()))
    }
}
