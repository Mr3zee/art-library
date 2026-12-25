package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant

private class SeedShelf(val name: String, val size: Int)

/** The first books of [seedLibraryBooks] are on the shelves, in this order. The other books are on the cart. */
private val shelves = listOf(SeedShelf("Other worlds", 12), SeedShelf("Classics", 14), SeedShelf("Ideas", 8))

private val lentOut = CustomStatus("status-lent", "Lent out", "#3f7f8c")

/** @property date `null` for a read without a date */
private class SeedRead(val date: String?, val ratingQuarters: Int? = null, val review: String? = null)

/** The reads by ISBN, oldest first. Each of these books has the status read, unless [statuses] has another one. */
private val reads: Map<String, List<SeedRead>> = mapOf(
    "9780441172719" to listOf(
        SeedRead("2012", 32, "Slow at the start, then impossible to put down."),
        SeedRead("2024-03-02", 40, "Even better the second time. The politics make sense now."),
    ),
    "9780441478125" to listOf(SeedRead("2021-11", 36, "The journey across the ice is the best part.")),
    "9780553293357" to listOf(SeedRead("2016", 29)),
    "9780345391803" to listOf(
        SeedRead("2008"),
        SeedRead("2015-07", 35),
        SeedRead("2025-05-25", 35, "Read it on Towel Day, of course."),
    ),
    "9780547928227" to listOf(SeedRead("2003", 40, "The first long book that I finished on my own.")),
    "9780060853983" to listOf(SeedRead("2019-06", 34, "Crowley and his car deserve their own shelf.")),
    "9780765382030" to listOf(SeedRead("2023-01-18", 28, "Great ideas, flat characters.")),
    "9780804139021" to listOf(SeedRead("2015-10-04", 32)),
    "9780141439518" to listOf(SeedRead("2018-02", 36, "Funnier than I expected.")),
    "9780451524935" to listOf(SeedRead(date = null, 36)),
    "9780061120084" to listOf(SeedRead("2011-08", 32)),
    "9780679720201" to listOf(SeedRead("2022-09-10", 24, "Short and cold. I respect it more than I like it.")),
    "9780141180144" to listOf(SeedRead("2009", 36), SeedRead("2020-04", 40, "The cat. Always the cat.")),
    "9780156453806" to listOf(SeedRead("2023-07-29", 40, "One city each evening.")),
    "9781590171998" to listOf(SeedRead("2024-12", 36, "A quiet life, told perfectly.")),
    "9780553380163" to listOf(SeedRead("2013", 28)),
    "9780465050659" to listOf(SeedRead("2020-10-11", 32, "I can't look at doors the same way.")),
)

/** The books that the user didn't finish. */
private val opinions = mapOf("9780374533557" to Opinion(16, "I stopped halfway and skimmed the rest."))

/** The private notes by ISBN. */
private val privateNotes = mapOf("9780804139021" to "Lent in spring. Ask for it before the summer.")

private val statuses: Map<String, StatusRef> = mapOf(
    "9780441569595" to StatusRef.BuiltIn(BuiltInStatus.IN_PROGRESS),
    "9780140449334" to StatusRef.BuiltIn(BuiltInStatus.IN_PROGRESS),
    "9780142437247" to StatusRef.BuiltIn(BuiltInStatus.POSTPONED),
    "9780465026562" to StatusRef.BuiltIn(BuiltInStatus.POSTPONED),
    "9780374533557" to StatusRef.BuiltIn(BuiltInStatus.DROPPED),
    "9780804139021" to StatusRef.Custom(lentOut.id),
    "9780062316097" to StatusRef.Custom(lentOut.id),
)

private val formats: Map<String, BookFormat> = mapOf(
    "9780441172719" to BookFormat.PAPER,
    "9780547928227" to BookFormat.PAPER,
    "9780441569595" to BookFormat.EBOOK,
    "9780804139021" to BookFormat.PAPER,
    "9780345539434" to BookFormat.AUDIOBOOK,
    "9780062316097" to BookFormat.PAPER,
    "9780307387899" to BookFormat.AUDIOBOOK,
)

internal fun MemoryState.addDemoAccount(signIn: Boolean) {
    val account = createAccount(InMemoryGateway.DEMO_USER_NAME, InMemoryGateway.DEMO_PASSWORD, "Demo Reader")
    val books = openWing(account, Wing.BOOKS)
    if (signIn) signedIn = account

    val rest = seedLibraryBooks.iterator()
    val items = mutableListOf<LibraryItem>()
    fun addItem(place: ItemPlace): String {
        val item = seedItem(books, rest.next(), place, number = items.size)
        items += item
        return item.id
    }

    val seedShelves = shelves.map { seed ->
        val id = nextId("shelf")
        Shelf(id, seed.name, itemIds = List(seed.size) { addItem(ItemPlace.OnShelf(id)) })
    }
    val cart = buildList { while (rest.hasNext()) add(addItem(ItemPlace.Cart)) }
    books.apply(
        MemoryChange(
            items = items,
            shelves = seedShelves,
            shelfOrder = seedShelves.map { it.id },
            cart = cart,
            customStatuses = listOf(lentOut),
        ),
    )
}

private fun MemoryState.seedItem(wing: MemoryWing, book: SeedBook, place: ItemPlace, number: Int): LibraryItem {
    val bookReads = reads[book.isbn13].orEmpty().map { seed ->
        Experience(nextId("read"), seed.date, seed.ratingQuarters, seed.review)
            .also { wing.readNumbers[it.id] = nextNumber() }
    }
    val status = when {
        place == ItemPlace.Cart -> null
        else -> statuses[book.isbn13]
            ?: StatusRef.BuiltIn(if (bookReads.isEmpty()) BuiltInStatus.NOT_STARTED else BuiltInStatus.FINISHED)
    }
    return LibraryItem(
        id = nextId("item"),
        kind = ItemKind.BOOK,
        recordId = store(book.toEdition()).id,
        place = place,
        status = status,
        format = formats[book.isbn13],
        reads = bookReads.asReversed().toList(),
        opinion = opinions[book.isbn13],
        privateNotes = privateNotes[book.isbn13],
        addedAt = Instant.parse("2025-01-10T18:00:00Z") + number.days,
    )
}
