package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.time.Clock
import kotlin.time.Duration.Companion.hours

/** The index of a book without a read. */
private const val UNFINISHED = 3

/** The room of a simulated user on another instance. */
internal fun sampleRoom(displayName: String): VisitedLibrary {
    val items = (seedOtherBooks + seedLibraryBooks).take(24).mapIndexed { index, book ->
        val isOnCart = index >= 20
        VisitedItem(
            id = "visited-$index",
            record = book.toEdition().toVisited(),
            status = when {
                isOnCart -> null
                index == UNFINISHED -> StatusRef.BuiltIn(BuiltInStatus.DROPPED)
                else -> StatusRef.BuiltIn(if (index % 3 == 0) BuiltInStatus.NOT_STARTED else BuiltInStatus.FINISHED)
            },
            reads = if (isOnCart || index % 3 == 0) emptyList() else listOf(VisitedRead("20${10 + index}", ratingQuarters = 20 + index * 3 % 21)),
            opinion = if (index == UNFINISHED) VisitedOpinion(ratingQuarters = 18, review = "Not for me.") else null,
        )
    }
    val ids = items.map { it.id }
    return VisitedLibrary(
        ownerDisplayName = displayName,
        wing = Wing.BOOKS,
        wings = listOf(Wing.BOOKS),
        shelves = listOf(
            Shelf("visited-shelf-1", "By the window", ids.subList(0, 12)),
            Shelf("visited-shelf-2", "To lend", ids.subList(12, 20)),
        ),
        cart = ids.subList(20, 24),
        items = items,
    )
}

/** The books of a large library of a friend on the shelves. Some more are on the cart. */
private const val LARGE_LIBRARY = 2_000

/** The number of books of a library that has more than one page. */
private const val TWO_PAGES = 700

/** A room with [bookCount] generated books on the shelves. The same number always gives the same room. */
internal fun largeRoom(displayName: String, bookCount: Int): VisitedLibrary {
    val state = MemoryState(RegistrationMode.CLOSED, Clock.System)
    state.addGeneratedAccount(signIn = false, bookCount)
    return state.accounts.values.single().wing(Wing.BOOKS).library.visible(displayName, SharingSwitches.DEFAULT, state::visitedRecord)
}

/**
 * Adds friends to the account of [MemorySeed.DEMO], for the development of the UI. The gateway needs a domain, here `a.example`.
 *
 * | Address | Case |
 * |---|---|
 * | `mila` on this instance | A friend with a small library and one hidden book |
 * | `kim@b.example` | A friend |
 * | `lee@offline.example` | A friend. The instance doesn't answer. |
 * | `noor@newlock.example` | A friend with a new lock |
 * | `sam@gone.example` | A friend. The first visit makes the friend "not available". |
 * | `bea@large.example` | A friend with more than 2,000 books, in several pages |
 * | `ivo@changing.example` | A friend who changes the library during each visit |
 * | `uma@lockcheck.example` | A friend. The own instance checks the key of the other one. |
 * | `max@toolarge.example` | A friend with a library that is too large for a visit |
 * | `zoe@paused.example` | A friend. The first visit makes the friend "paused". |
 * | `pia@old.example` | A friend on an instance that needs an update |
 * | `ron@waiting.example` | A friend. The other instance doesn't know about the acceptance yet. |
 * | `oskar` on this instance | A letter: a friend request |
 * | `gus@newkey.example` | A letter: a friend request with a new lock |
 * | `finn@cross.example` | A letter, and a sent request to the same address with a link that isn't confirmed (P-092) |
 * | `asta@again.example` | A friend and a letter: the friend asks again |
 * | `liv@invited.example` | A friend and a letter: the person used an invite link |
 * | `ada@b.example` | A sent request |
 * | `olga` on this instance | A sent request. Olga blocks the account, and nothing shows it. |
 * | `nobody@b.example` | A sent request to a user who doesn't exist. It looks like the one to Olga. |
 * | `rosa` on this instance, `ben@b.example` | Users without a friendship and without a request |
 * | `eve@b.example` | A sent request with an invite that isn't valid |
 * | `rude@b.example`, `spam.example` | The blocks of the account |
 *
 * The account also has one open and one used invite link, the letter that friends exist now, and the letter about a used password link. The password of each account is [InMemoryGateway.DEMO_PASSWORD].
 */
fun InMemoryGateway.addDemoFriends() {
    val demo = state.accounts.getValue(InMemoryGateway.DEMO_USER_NAME).account
    val mila = state.createAccount("mila", InMemoryGateway.DEMO_PASSWORD, "Mila Stern")
    val oskar = state.createAccount("oskar", InMemoryGateway.DEMO_PASSWORD, "Oskar Lind")
    val olga = state.createAccount("olga", InMemoryGateway.DEMO_PASSWORD, "Olga Weiss")
    state.createAccount("rosa", InMemoryGateway.DEMO_PASSWORD, "Rosa Klein")
    otherInstances.addUser("ben@b.example", "Ben")
    // The other ones never opened the app.
    state.addSmallLibrary(mila)
    memoryFriends.switches[mila.account.id] = SharingSwitches.DEFAULT

    fun send(address: String, invite: InviteTicket? = null) {
        // The demo has more requests than a user can send in one day.
        memoryFriends.forgetSentTimes(demo.id)
        memoryFriends.sendRequest(demo.id, address, invite)
    }

    fun befriend(address: String, name: String, library: VisitedLibrary = sampleRoom(name)) {
        otherInstances.addUser(address, name, library)
        send(address)
        otherInstances.acceptRequest(address, demo.userName)
    }

    befriendOnThisInstance(mila)
    memoryFriends.sendRequest(oskar.account.id, demo.userName, invite = null)
    befriend("kim@b.example", "Kim")
    befriend("lee@offline.example", "Lee")
    otherInstances.setOnline("offline.example", isOnline = false)
    befriend("noor@newlock.example", "Noor")
    befriend("sam@gone.example", "Sam")
    otherInstances.forget("sam@gone.example", demo.userName)
    befriend("bea@large.example", "Bea", largeRoom("Bea", LARGE_LIBRARY))
    befriend("ivo@changing.example", "Ivo", largeRoom("Ivo", TWO_PAGES))
    otherInstances.changeDuringVisits("changing.example")
    befriend("uma@lockcheck.example", "Uma")
    otherInstances.setLockChecked("lockcheck.example", isChecked = true)
    befriend("max@toolarge.example", "Max")
    otherInstances.setTooLarge("max@toolarge.example", isTooLarge = true)
    befriend("zoe@paused.example", "Zoe")
    otherInstances.setPaused("paused.example", isPaused = true)
    befriend("pia@old.example", "Pia")
    otherInstances.setCompatible("old.example", isCompatible = false)

    otherInstances.addUser("ron@waiting.example", "Ron")
    send("ron@waiting.example")
    otherInstances.setOnline("waiting.example", isOnline = false)
    otherInstances.acceptRequest("ron@waiting.example", demo.userName)

    otherInstances.addUser("gus@newkey.example", "Gus")
    otherInstances.sendRequest("gus@newkey.example", demo.userName)
    otherInstances.changeLock("newkey.example")

    val wrongTicket = InviteTicket(code = "a".repeat(26), keyId = "b".repeat(26))
    otherInstances.addUser("finn@cross.example", "Finn")
    send("finn@cross.example", wrongTicket)
    otherInstances.sendRequest("finn@cross.example", demo.userName)

    befriend("asta@again.example", "Asta")
    otherInstances.forget("asta@again.example", demo.userName)
    otherInstances.sendRequest("asta@again.example", demo.userName)

    otherInstances.addUser("liv@invited.example", "Liv")
    otherInstances.sendRequest("liv@invited.example", demo.userName, memoryFriends.createInvite(demo.id, age = 1.hours).link)
    // The newest invite is the first one in the row. With the same millisecond for both, the speed of the computer decided the order.
    memoryFriends.createInvite(demo.id)

    send("ada@b.example")
    memoryFriends.addBlock(olga.account.id, BlockTarget.Address(demo.userName))
    send("olga")
    send("nobody@b.example")
    // The letters come in the order in which the app has them for equal times. So the order doesn't depend on the speed of the computer.
    otherInstances.changeLock("newlock.example")
    send("eve@b.example", wrongTicket)
    memoryFriends.endInvalidInvite(demo.id, "eve@b.example")
    memoryFriends.addBlock(demo.id, BlockTarget.Address("rude@b.example"))
    memoryFriends.addBlock(demo.id, BlockTarget.Domain("spam.example"))
    memoryFriends.forgetSentTimes(demo.id)
    memoryFriends.friendsLetters += demo.id
    val account = state.accounts.getValue(demo.userName)
    account.account = demo.copy(passwordLinkUsedAt = state.clock.now(), lastPasswordLinkUseAt = state.clock.now())
    memoryFriends.ownKeySince = state.clock.now()
}

/**
 * Adds one friend on this instance for each combination of four sharing switches. The name has the visible parts: `see-ratings-dates`, or `see-nothing`.
 * The libraries are equal and have only books, so the switch of the progress changes nothing. [addFriendsWithRooms] has friends for that switch.
 */
internal fun InMemoryGateway.addFriendsWithEachSwitch() {
    for (number in 0 until 16) {
        val switches = SharingSwitches(
            showRatings = number and 1 != 0,
            showDates = number and 2 != 0,
            showReviews = number and 4 != 0,
            showWishlist = number and 8 != 0,
            showProgress = true,
        )
        val parts = listOfNotNull(
            "ratings".takeIf { switches.showRatings },
            "dates".takeIf { switches.showDates },
            "reviews".takeIf { switches.showReviews },
            // The longest name has 30 characters.
            "cart".takeIf { switches.showWishlist },
        ).ifEmpty { listOf("nothing") }
        val account = state.createAccount("see-" + parts.joinToString("-"), InMemoryGateway.DEMO_PASSWORD, "Sees " + parts.joinToString(", "))
        state.addSmallLibrary(account)
        memoryFriends.switches[account.account.id] = switches
        befriendOnThisInstance(account)
    }
}

internal fun InMemoryGateway.addManyFriends(count: Int) {
    val demo = state.accounts[InMemoryGateway.DEMO_USER_NAME]?.account ?: return
    val names = listOf("Anna", "Boris", "Chen", "Dora", "Emil", "Farah", "Goran", "Hana", "Igor", "Jana", "Karl", "Lena", "Milo")
    val surnames = listOf("Berg", "Costa", "Diaz", "Engel", "Fischer", "Gomez", "Haas", "Ivanova", "Jensen", "Kovacs", "Lang")
    repeat(count) { index ->
        val name = "${names[index % names.size]} ${surnames[index / names.size % surnames.size]}"
        val address = "${name.lowercase().replace(' ', '-')}-${index + 1}@many.example"
        otherInstances.addUser(address, name)
        memoryFriends.forgetSentTimes(demo.id)
        memoryFriends.sendRequest(demo.id, address, invite = null)
        otherInstances.acceptRequest(address, demo.userName)
    }
    memoryFriends.forgetSentTimes(demo.id)
}

internal fun InMemoryGateway.befriendOnThisInstance(friend: MemoryAccount) {
    val demo = state.accounts.getValue(InMemoryGateway.DEMO_USER_NAME).account
    memoryFriends.sendRequest(friend.account.id, demo.userName, invite = null)
    memoryFriends.forgetSentTimes(demo.id)
    memoryFriends.sendRequest(demo.id, friend.account.userName, invite = null)
}

private fun MemoryState.crossedOutLines(title: String) = listOf(
    CrossedOutLine(nextId("line"), CrossedOutKind.READ, "2019", ratingQuarters = 9, text = "A crossed-out read of $title."),
    CrossedOutLine(nextId("line"), CrossedOutKind.OPINION, ratingQuarters = 7, text = "A crossed-out opinion about $title."),
    CrossedOutLine(nextId("line"), CrossedOutKind.NOTES, text = "A crossed-out note about $title."),
)

internal fun MemoryState.addSmallLibrary(account: MemoryAccount) {
    val books = openWing(account, Wing.BOOKS)
    val shelf = books.library.shelves.single()
    val items = seedOtherBooks.take(8).mapIndexed { index, book ->
        val read = Experience(nextId("read"), "2024-0${index + 1}", ratingQuarters = 12 + index * 5, review = "A note about ${book.title}.")
        books.readNumbers[read.id] = nextNumber()
        val isOnCart = index >= 6
        LibraryItem(
            id = nextId("item"),
            kind = ItemKind.BOOK,
            recordId = store(book.toEdition()).id,
            place = if (isOnCart) ItemPlace.Cart else ItemPlace.OnShelf(shelf.id),
            status = if (isOnCart) null else StatusRef.BuiltIn(BuiltInStatus.FINISHED),
            reads = if (isOnCart) emptyList() else listOf(read),
            addedAt = clock.now(),
            hidden = index == 2,
            // A visitor must never see them (P-125).
            crossedOut = if (isOnCart) emptyList() else crossedOutLines(book.title),
        )
    }
    val (cart, library) = items.partition { it.place == ItemPlace.Cart }
    books.apply(
        MemoryChange(
            items = items,
            shelves = listOf(shelf.copy(itemIds = library.map { it.id })),
            cart = cart.map { it.id },
        ),
    )
}
