package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.BookFormat
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.CrossedOutKind
import io.github.mr3zee.artlibrary.library.v1.GetLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.Item
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.Place
import io.github.mr3zee.artlibrary.library.v1.Pose
import io.github.mr3zee.artlibrary.library.v1.presence
import kotlin.random.Random

/** The items in the order of the shelves, then of the cart. It doesn't depend on the IDs. */
fun GetLibraryResponse.itemsInOrder(): List<Item> {
    val byId = items.associateBy { it.id }
    return (shelves.flatMap { it.itemIds } + cart.itemIds).map(byId::getValue)
}

/**
 * An owner who makes random changes. The service makes random IDs, so each choice uses a position and never an ID. The same
 * seed then gives the same [log].
 */
class RandomOwner(private val random: Random, private val calls: AccountCalls, private val sharing: SharingCalls) {
    /** One line for each change, with positions in place of IDs. */
    val log = mutableListOf<String>()

    /** Makes one change, or none when the library has nothing for it. Returns the name of the change. */
    suspend fun act(): String {
        val library = calls.get()
        val items = library.itemsInOrder()
        val crated = library.crate.items
        if (items.isEmpty()) return add(library)
        val index = items.indices.random(random)
        val item = items[index]
        val shelfItem = items.indices.filter { items[it].place.kind is Place.Kind.ShelfId }.randomOrNull(random)
        val reads = items.flatMap { it.reads }
        val read = reads.indices.randomOrNull(random)
        val shelfIndex = library.shelves.indices.random(random)
        val shelf = library.shelves[shelfIndex]
        val statuses = library.customStatuses.statuses
        val statusIndex = statuses.indices.randomOrNull(random)
        val status = statusIndex?.let { statuses[it].id }
        return when (val action = random.nextInt(38)) {
            in 0..2 -> add(library)
            in 3..5 -> {
                val place = if (item.reads.isEmpty() && !item.presence.hasOpinion) randomPlace(library) else shelfIndex
                val target = random.nextInt(6)
                val pose = poseFor(place, target)
                calls.moveItem(item.id, library.place(place), target, pose)
                done("move", index, place, target, pose?.kind?.let { it::class.simpleName })
            }
            6 -> {
                calls.removeItem(item.id)
                done("remove", index)
            }
            in 7..9 -> {
                val hidden = random.nextInt(3) > 0
                sharing.setHidden(item.id, hidden)
                done("hide", index, hidden)
            }
            10, 11 -> {
                val on = List(4) { random.nextInt(3) > 0 }
                sharing.setSwitches(switches(on[0], on[1], on[2], on[3]))
                done("switch", on)
            }
            12, 13 -> {
                val values = values()
                shelfItem?.let { calls.addRead(items[it].id, values.toContent()) }
                done("read", shelfItem, values)
            }
            14 -> {
                val values = values()
                read?.let { calls.updateRead(reads[it].id, values.toContent()) }
                done("update of a read", read, values)
            }
            15 -> {
                read?.let { calls.crossOutRead(reads[it].id) }
                done("cross out", read)
            }
            16 -> {
                val format = listOf(null, BookFormat.PAPER, BookFormat.EBOOK).random(random)
                if (item.kind == ItemKind.BOOK) calls.setFormat(item.id, format)
                done("format", index, format?.number)
            }
            17 -> {
                shelfItem?.let { calls.setStatus(items[it].id, status?.let(::custom) ?: builtIn(BuiltInStatus.IN_PROGRESS)) }
                done("status", shelfItem, statusIndex)
            }
            18 -> {
                val name = "Status ${random.nextInt(3)}"
                val choice = if (status == null) 0 else random.nextInt(4)
                when {
                    choice == 1 && library.cutStatuses.statuses.size < 20 -> calls.deleteStatus(checkNotNull(status), BuiltInStatus.FINISHED)
                    choice == 0 && statuses.size < 5 -> {
                        val new = calls.createStatus(name, "#aabbcc").statusId
                        shelfItem?.let { calls.setStatus(items[it].id, custom(new)) }
                    }
                    else -> calls.updateStatus(checkNotNull(status), name, "#ddeeff")
                }
                done("custom status", choice, statusIndex, name, shelfItem)
            }
            19 -> {
                val target = random.nextInt(3)
                val choice = if (library.shelves.size < 2) 0 else random.nextInt(4)
                when (choice) {
                    0 -> calls.createShelf("New", target)
                    1 -> calls.moveShelf(shelf.id, target)
                    2 -> calls.renameShelf(shelf.id, "Shelf $target")
                    else -> if (library.oldShelves.shelves.size < 10) calls.deleteShelf(shelf.id, library.shelves.first { it.id != shelf.id }.id)
                }
                done("shelf", choice, shelfIndex, target)
            }
            20, 21 -> {
                // Without a rating and a review, this crosses the opinion out.
                val values = values()
                shelfItem?.let { calls.setOpinion(items[it].id, opinion(values.ratingQuarters, values.review)) }
                done("opinion", shelfItem, values)
            }
            22, 23 -> {
                val text = listOf(null, PRIVATE_NOTES, "$PRIVATE_NOTES 2").random(random)
                // An item without notes has nothing to cross out.
                val target = if (text != null) index else items.indices.filter { items[it].presence.hasPrivateNotes }.randomOrNull(random) ?: index
                calls.setPrivateNotes(items[target].id, text)
                done("private notes", target, text)
            }
            24 -> {
                calls.putInCrate(item.id, crated.map { it.item.id })
                done("crate", index)
            }
            25, 26 -> {
                val back = crated.indices.randomOrNull(random)
                back?.let {
                    val book = crated[it]
                    if (book.presence.hasFrom) calls.moveItem(book.item.id, book.from.place, book.from.index)
                    else calls.moveItem(book.item.id, shelf(shelf.id), 0)
                }
                done("take back", back)
            }
            27 -> {
                val fallen = crated.indices.filter { random.nextBoolean() }
                if (fallen.isNotEmpty()) calls.emptyCrate(fallen.map { crated[it].item.id })
                done("empty", fallen)
            }
            28, 29 -> {
                val old = library.oldShelves.shelves.indices.randomOrNull(random)
                val target = listOf(null, 0, 2).random(random)
                old?.let { calls.restoreShelf(library.oldShelves.shelves[it].id, target) }
                done("hang up", old, target)
            }
            30 -> {
                // A status with books is the interesting case, and few libraries get one by chance.
                val all = library.cutStatuses.statuses
                val cut = all.indices.filter { all[it].itemIds.isNotEmpty() }.randomOrNull(random)
                if (cut == null && shelfItem != null && statuses.size < 6 && all.size < 20) {
                    val new = calls.createStatus("Cut", "#aabbcc").statusId
                    calls.setStatus(items[shelfItem].id, custom(new))
                    calls.deleteStatus(new, BuiltInStatus.FINISHED)
                    return done("cut", shelfItem)
                }
                if (statuses.size < 6) cut?.let { calls.restoreStatus(all[it].id) }
                done("sew", cut)
            }
            31 -> {
                val old = library.oldShelves.shelves.indices.filter { random.nextInt(3) == 0 }
                for (index in old) calls.deleteOldShelf(library.oldShelves.shelves[index].id)
                val cut = library.cutStatuses.statuses.indices.filter { random.nextInt(3) == 0 }
                for (index in cut) calls.deleteCutStatus(library.cutStatuses.statuses[index].id)
                done("throw away", old, cut)
            }
            32 -> {
                val order = shelf.itemIds.indices.shuffled(random)
                calls.reorderShelf(shelf.id, order.map { shelf.itemIds[it] })
                done("tidy up", shelfIndex, order)
            }
            33 -> {
                if (shelf.handItemIds.isNotEmpty()) calls.restoreOrder(shelf.id)
                done("as it was", shelfIndex)
            }
            34, 35 -> {
                // The private notes are only for the owner.
                val isNotes = random.nextBoolean()
                val lines = items.filter { it.place.kind is Place.Kind.ShelfId }.flatMap { it.crossedOut }.filter { (it.kind == CrossedOutKind.NOTES) == isNotes }
                val line = lines.indices.randomOrNull(random)
                line?.let { calls.restoreLine(lines[it].id) }
                done(if (isNotes) "write notes again" else "write again", line)
            }
            36, 37 -> {
                val lines = items.flatMap { it.crossedOut }
                val line = lines.indices.randomOrNull(random)
                line?.let { calls.rubOutLine(lines[it].id) }
                done("rub out", line)
            }
            else -> error("$action")
        }
    }

    companion object {
        /** A part of all private notes. */
        const val PRIVATE_NOTES = "Canarynotes ж"
    }

    private fun done(name: String, vararg values: Any?): String {
        log += "$name ${values.toList()}"
        return name
    }

    private suspend fun add(library: GetLibraryResponse): String {
        val place = randomPlace(library)
        val target = random.nextInt(8)
        val pose = poseFor(place, target)
        calls.addItem(library.place(place), target, pose = pose)
        return done("add", place, target, pose?.kind?.let { it::class.simpleName })
    }

    /** Only an item on a shelf has one. */
    private fun poseFor(place: Int, target: Int): Pose? = if (place < 0) null else listOf(null, NEW_STACK, null, STANDING)[target % 4]

    /** Returns the position of a shelf, or -1 for the cart. */
    private fun randomPlace(library: GetLibraryResponse): Int =
        if (random.nextInt(3) == 0) -1 else library.shelves.indices.random(random)

    private fun GetLibraryResponse.place(position: Int): Place = if (position < 0) CART else shelf(shelves[position].id)

    private data class Values(val date: String?, val ratingQuarters: Int?, val review: String?) {
        fun toContent() = content(date, ratingQuarters, review)
    }

    /** Few different values, so equal dates and changes without an effect are frequent. */
    private fun values() = Values(
        date = listOf(null, "2020", "2020-03", "2021-01-05").random(random),
        ratingQuarters = listOf(null, 4, 33, 34, 40).random(random),
        review = listOf(null, "Good", "Плохо 👎").random(random),
    )
}
