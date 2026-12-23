package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.library.BookRead
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.domain.BuiltInStatus

/** The index of a book without a read. */
private const val UNFINISHED = 3

/** The room of a simulated user on another instance. */
internal fun sampleRoom(displayName: String): VisitedLibrary {
    val items = (seedOtherBooks + seedLibraryBooks).take(24).mapIndexed { index, book ->
        val isOnCart = index >= 20
        VisitedItem(
            id = "visited-$index",
            edition = book.toEdition().toVisited(),
            status = when {
                isOnCart -> null
                index == UNFINISHED -> StatusRef.BuiltIn(BuiltInStatus.DROPPED)
                else -> StatusRef.BuiltIn(if (index % 3 == 0) BuiltInStatus.UNREAD else BuiltInStatus.READ)
            },
            reads = if (isOnCart || index % 3 == 0) emptyList() else listOf(VisitedRead("20${10 + index}", ratingQuarters = 20 + index * 3 % 21)),
            opinion = if (index == UNFINISHED) VisitedOpinion(ratingQuarters = 18, review = "Not for me.") else null,
        )
    }
    val ids = items.map { it.id }
    return VisitedLibrary(
        ownerDisplayName = displayName,
        shelves = listOf(
            Shelf("visited-shelf-1", "By the window", ids.subList(0, 12)),
            Shelf("visited-shelf-2", "To lend", ids.subList(12, 20)),
        ),
        cart = ids.subList(20, 24),
        items = items,
    )
}

/**
 * Adds friends to the account of [MemorySeed.DEMO], for the development of the UI. The gateway needs a domain.
 *
 * | Address | Case |
 * |---|---|
 * | `mila` on this instance | A friend with a small library and one hidden book |
 * | `oskar` on this instance | A letter: a friend request |
 * | `kim@b.example` | A friend |
 * | `lee@offline.example` | A friend. The instance doesn't answer. |
 * | `noor@newlock.example` | A friend with a new lock |
 * | `sam@gone.example` | A friend. The first visit makes the friend "not available". |
 * | `ada@b.example` | A sent request |
 *
 * The password of each account is [InMemoryGateway.DEMO_PASSWORD].
 */
fun InMemoryGateway.addDemoFriends() {
    val demo = state.accounts.getValue(InMemoryGateway.DEMO_USER_NAME).account
    val mila = state.createAccount("mila", InMemoryGateway.DEMO_PASSWORD, "Mila Stern")
    state.createAccount("oskar", InMemoryGateway.DEMO_PASSWORD, "Oskar Lind")
    state.addSmallLibrary(mila)

    memoryFriends.sendRequest(mila.account.id, demo.userName, invite = null)
    memoryFriends.sendRequest(demo.id, "mila", invite = null)
    memoryFriends.sendRequest(state.accounts.getValue("oskar").account.id, demo.userName, invite = null)

    val names = mapOf(
        "kim@b.example" to "Kim",
        "lee@offline.example" to "Lee",
        "noor@newlock.example" to "Noor",
        "sam@gone.example" to "Sam",
    )
    for ((address, name) in names) {
        otherInstances.addUser(address, name)
        memoryFriends.sendRequest(demo.id, address, invite = null)
        otherInstances.acceptRequest(address, demo.userName)
    }
    otherInstances.setOnline("offline.example", isOnline = false)
    otherInstances.changeLock("newlock.example")
    otherInstances.forget("sam@gone.example", demo.userName)
    memoryFriends.sendRequest(demo.id, "ada@b.example", invite = null)
}

private fun MemoryState.addSmallLibrary(account: MemoryAccount) {
    val shelf = account.library.shelves.single()
    val items = seedOtherBooks.take(8).mapIndexed { index, book ->
        val read = BookRead(nextId("read"), "2024-0${index + 1}", ratingQuarters = 12 + index * 5, review = "A note about ${book.title}.")
        account.readNumbers[read.id] = nextNumber()
        val isOnCart = index >= 6
        LibraryItem(
            id = nextId("item"),
            editionId = store(book.toEdition()).id,
            place = if (isOnCart) ItemPlace.Cart else ItemPlace.OnShelf(shelf.id),
            status = if (isOnCart) null else StatusRef.BuiltIn(BuiltInStatus.READ),
            reads = if (isOnCart) emptyList() else listOf(read),
            addedAt = clock.now(),
            hidden = index == 2,
        )
    }
    val (cart, library) = items.partition { it.place == ItemPlace.Cart }
    account.apply(
        LibraryChange(
            revision = 0,
            items = items,
            shelves = listOf(shelf.copy(itemIds = library.map { it.id })),
            cart = cart.map { it.id },
        ),
    )
}
