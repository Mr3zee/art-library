package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.BookFormat
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.GetLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.Place
import kotlin.random.Random

/** An owner who makes random changes. The same seed gives the same changes. */
class RandomOwner(private val random: Random, private val calls: AccountCalls, private val sharing: SharingCalls) {
    /** Makes one change. Returns its name, and `true` when the change is one of the sharing. */
    suspend fun act(): Pair<String, Boolean> {
        val library = calls.get()
        val item = library.items.sortedBy { it.id }.randomOrNull(random) ?: return "add" to add(library)
        val onShelf = library.items.filter { it.place.kind is Place.Kind.ShelfId }.sortedBy { it.id }.randomOrNull(random)
        val read = library.items.flatMap { it.reads }.sortedBy { it.id }.randomOrNull(random)
        val shelf = library.shelves.random(random)
        val status = library.customStatuses.statuses.randomOrNull(random)
        return when (val action = random.nextInt(20)) {
            in 0..2 -> "add" to add(library)
            in 3..5 -> {
                val target = if (item.reads.isEmpty()) place(library) else shelf(shelf.id)
                calls.moveItem(item.id, target, random.nextInt(6))
                "move" to false
            }
            6 -> { calls.removeItem(item.id); "remove" to false }
            in 7..9 -> { sharing.setHidden(item.id, random.nextInt(3) > 0); "hide" to true }
            10, 11 -> {
                val on = List(4) { random.nextInt(3) > 0 }
                sharing.setSwitches(switches(on[0], on[1], on[2], on[3]))
                "switch" to true
            }
            12, 13 -> { onShelf?.let { calls.addRead(it.id, content()) }; "read" to false }
            14 -> { read?.let { calls.updateRead(it.id, content()) }; "update of a read" to false }
            15 -> { read?.let { calls.deleteRead(it.id) }; "delete of a read" to false }
            16 -> {
                val format = listOf(null, BookFormat.PAPER, BookFormat.EBOOK).random(random)
                calls.setFormat(item.id, format)
                "format" to false
            }
            17 -> {
                val value = status?.let { custom(it.id) } ?: builtIn(BuiltInStatus.READING)
                onShelf?.let { calls.setStatus(it.id, value) }
                "status" to false
            }
            18 -> {
                when {
                    status == null || random.nextBoolean() && library.customStatuses.statuses.size < 5 ->
                        calls.createStatus("Status ${random.nextInt(3)}", "#aabbcc")
                    random.nextBoolean() -> calls.deleteStatus(status.id, BuiltInStatus.READ)
                    else -> calls.updateStatus(status.id, "Status ${random.nextInt(3)}", "#ddeeff")
                }
                "custom status" to false
            }
            19 -> {
                when {
                    library.shelves.size < 2 || random.nextInt(3) == 0 -> calls.createShelf("New", random.nextInt(3))
                    random.nextBoolean() -> calls.moveShelf(shelf.id, random.nextInt(3))
                    random.nextBoolean() -> calls.renameShelf(shelf.id, "Shelf ${random.nextInt(2)}")
                    else -> calls.deleteShelf(shelf.id, library.shelves.first { it.id != shelf.id }.id)
                }
                "shelf" to false
            }
            else -> error("$action")
        }
    }

    private suspend fun add(library: GetLibraryResponse): Boolean {
        calls.addItem(place(library), random.nextInt(8))
        return false
    }

    private fun place(library: GetLibraryResponse): Place =
        if (random.nextInt(3) == 0) CART else shelf(library.shelves.random(random).id)

    /** Few different values, so equal dates and changes without an effect are frequent. */
    private fun content() = content(
        date = listOf("2020", "2020-03", "2021-01-05").random(random),
        rating = listOf(null, 1, 10).random(random),
        review = listOf(null, "Good", "Плохо 👎").random(random),
    )
}
