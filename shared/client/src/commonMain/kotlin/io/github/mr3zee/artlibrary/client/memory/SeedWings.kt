package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant

/** @property records the IDs of records from [addDemoRecords] */
internal class WingShelf(val name: String, val records: List<String>)

/**
 * @property cart the IDs of records from [addDemoRecords]
 * @property more items at the end of the last shelf. They get the last IDs, so the other items keep theirs.
 */
internal class DemoWing(val shelves: List<WingShelf>, val cart: List<String>, val more: List<String> = emptyList())

internal fun ids(kind: String, numbers: IntRange) = numbers.map { "$kind-$it" }

private val demoWings = mapOf(
    Wing.VIDEO to DemoWing(
        listOf(WingShelf("Late shows", ids("film", 1..14)), WingShelf("Long evenings", ids("series", 1..5) + ids("film", 15..18))),
        cart = ids("film", 30..32) + "series-9",
        // 10, 20, and 40 seasons.
        more = listOf("series-8", "series-11", "series-12", OWN_FILM, OWN_SERIES),
    ),
    Wing.GAMES to DemoWing(
        listOf(WingShelf("Finished some day", ids("game", 1..12)), WingShelf("With friends", ids("game", 13..18))),
        cart = ids("game", 40..42),
        // With the first 18 games, at least one for each group of platforms.
        more = listOf(23, 25, 30, 31, 33, 34, 35, 38, 47, 57, 58).map { "game-$it" } + OWN_GAME,
    ),
)

/**
 * Opens the wings after the books, with items from the invented records. The wing of the books changes nothing here.
 *
 * @param generatedFilms more than 0 puts this number of generated films into the wing of the films in place of the invented ones
 */
internal fun MemoryState.addDemoWings(account: MemoryAccount, wings: Set<Wing>, generatedFilms: Int) {
    for ((wing, demo) in demoWings) {
        if (wing !in wings) continue
        if (wing == Wing.VIDEO && generatedFilms > 0) addGeneratedFilms(account, generatedFilms) else {
            addOwnRecords(account, wing)
            addDemoWing(openWing(account, wing), demo)
        }
    }
}

internal fun MemoryState.addDemoWing(wing: MemoryWing, demo: DemoWing) {
    val own = CustomStatus(nextId("status"), "Lent out", "#3f7f8c")
    val items = mutableListOf<LibraryItem>()
    fun add(recordId: String, place: ItemPlace): String {
        val number = items.size
        val status = when {
            place == ItemPlace.Cart -> null
            number % 7 == 3 -> StatusRef.Custom(own.id)
            number % 3 == 0 -> StatusRef.BuiltIn(BuiltInStatus.FINISHED)
            else -> StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED)
        }
        val reads = if (status != StatusRef.BuiltIn(BuiltInStatus.FINISHED)) emptyList() else listOf(
            Experience(nextId("read"), "${2010 + number % 15}", ratingQuarters = 16 + number % 25, review = "A good evening.".takeIf { number % 2 == 0 }),
        )
        for (read in reads) wing.readNumbers[read.id] = nextNumber()
        items += LibraryItem(
            id = nextId("item"),
            kind = records.getValue(recordId).kind,
            recordId = recordId,
            place = place,
            status = status,
            reads = reads,
            addedAt = Instant.parse("2025-06-10T18:00:00Z") + number.days,
        )
        return items.last().id
    }

    val named = demo.shelves.map { seed ->
        val id = nextId("shelf")
        Shelf(id, seed.name, seed.records.map { add(it, ItemPlace.OnShelf(id)) })
    }
    val cart = demo.cart.map { add(it, ItemPlace.Cart) }
    val last = named.last()
    val shelves = named.dropLast(1) + last.copy(itemIds = last.itemIds + demo.more.map { add(it, ItemPlace.OnShelf(last.id)) })
    val written = items.map { if (it.place == ItemPlace.Cart) it else withDemoCard(wing, it) }
    wing.apply(MemoryChange(items = written, shelves = shelves, shelfOrder = shelves.map { it.id }, cart = cart, customStatuses = listOf(own)))
}
