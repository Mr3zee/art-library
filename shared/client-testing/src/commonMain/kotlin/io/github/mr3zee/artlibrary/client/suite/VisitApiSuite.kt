package io.github.mr3zee.artlibrary.client.suite

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.VisitPage
import io.github.mr3zee.artlibrary.api.friends.VisitResponse
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedPose
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.friends.WingSharing
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.CoverCrops
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemPose
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.ItemTray
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.SetCoverCropsRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.deleteItem
import io.github.mr3zee.artlibrary.client.friends.CopyResult
import io.github.mr3zee.artlibrary.client.friends.VisitApi
import io.github.mr3zee.artlibrary.client.friends.VisitPart
import io.github.mr3zee.artlibrary.client.friends.VisitStep
import io.github.mr3zee.artlibrary.client.friends.WishlistCopy
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.io.encoding.Base64
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Clock

/** What a friend sees, with a friendship on one instance: the visit, hidden books, the switches, and the copy. */
abstract class VisitApiSuite : FriendsSuite() {
    /** Ann owns the library, and Bob visits it. Cat isn't a friend. [isReviewed]: Ann confirmed "What friends see". */
    private fun test(isReviewed: Boolean = true, block: suspend () -> Unit) = run {
        register("ann", "bob", "cat")
        if (isReviewed) switches(SharingSwitches.DEFAULT)
        befriend("ann", "bob")
        block()
    }

    private suspend fun visit(knownVersion: String? = null): VisitResponse =
        friend("bob", "ann").id.let { person("bob") { visits.visit(it, knownVersion) } }

    private suspend fun room(): VisitedLibrary = assertNotNull(visit().library)

    /** Adds a manual edition for Ann. Returns the item ID. */
    private suspend fun add(title: String, isOnCart: Boolean = false, review: String? = null): String = person("ann") {
        val edition = books.createManual(ManualBookRequest(title, authors = listOf("Author")))
        val place = if (isOnCart) ItemPlace.Cart else ItemPlace.OnShelf(library.getLibrary().shelves.first().id)
        val id = library.addItem(edition.id, ItemTarget(place, Int.MAX_VALUE)).itemId
        if (!isOnCart) library.addRead(id, ReadRequest("2024-05", ratingQuarters = 29, review = review))
        id
    }

    private suspend fun hide(itemId: String, hidden: Boolean = true) = person("ann") { sharing.setHidden(itemId, hidden) }
    private suspend fun switches(switches: SharingSwitches) = person("ann") { sharing.setSwitches(switches) }

    // The visit.

    @Test
    fun showsTheRoom() = test {
        val first = add("First", review = "Good")
        val second = add("Second")
        val wish = add("Wish", isOnCart = true)
        val own = person("ann") { library.getLibrary() }

        val room = room()
        assertEquals("ANN", room.ownerDisplayName)
        assertEquals(own.shelves, room.shelves)
        assertEquals(listOf(wish), room.cart)
        assertEquals(listOf(first, second, wish), room.items.map { it.id })
        assertEquals(listOf("First", "Second", "Wish"), room.items.map { it.record.title })
        assertEquals(listOf(VisitedRead("2024-05", 29, "Good")), room.items.first().reads)
        assertEquals(own.items.first { it.id == first }.status, room.items.first().status)
        assertNull(room.items.last().status)
        assertNull(assertIs<VisitedEdition>(room.items.first().record).sourceKey)
    }

    @Test
    fun onlyActiveFriendsVisit() = test {
        val friend = friend("bob", "ann").id
        // The ID belongs to Bob.
        assertError(404, ApiErrorCode.NOT_FRIENDS) { person("cat") { visits.visit(friend) } }
        assertError(404, ApiErrorCode.NOT_FRIENDS) { person("bob") { visits.visit("wrong") } }

        val request = send("cat", "ann").sentRequests.single().id
        assertError(404, ApiErrorCode.NOT_FRIENDS) { person("cat") { visits.visit(request) } }
        val letter = letter("ann").id
        assertError(404, ApiErrorCode.NOT_FRIENDS) { person("ann") { visits.visit(letter) } }
    }

    @Test
    fun endTakesEffectAtOnce() = test {
        val friend = friend("bob", "ann").id
        val version = visit().version
        val own = friend("ann", "bob").id
        person("ann") { friends.removeFriend(own) }
        assertError(404, ApiErrorCode.NOT_FRIENDS) { person("bob") { visits.visit(friend, version) } }

        befriend("ann", "bob")
        assertError(404, ApiErrorCode.NOT_FRIENDS) { person("bob") { visits.visit(friend) } }
        val next = friend("bob", "ann").id
        person("ann") { friends.addBlock(BlockTarget.Address("bob")) }
        assertError(404, ApiErrorCode.NOT_FRIENDS) { person("bob") { visits.visit(next) } }
    }

    @Test
    fun confirmsOpenRoom() = test {
        val book = add("First")
        val version = visit().version
        assertEquals(VisitResponse(version), visit(version))
        assertNotNull(visit("wrong").library)

        add("Second")
        val changed = visit(version)
        assertNotEquals(version, changed.version)
        assertEquals(2, changed.library?.items?.size)

        hide(book)
        assertEquals(1, visit(changed.version).library?.items?.size)
    }

    // The pages of a large library.

    /** Adds one book with long reviews, so the library has some pages. A page has at most 384 KiB. */
    private suspend fun addLargeBook(): String = add("Large").also { id ->
        person("ann") { repeat(50) { library.addRead(id, ReadRequest("2025", ratingQuarters = 4, review = "$it".padEnd(10_000, 'ж'))) } }
    }

    @Test
    fun largeLibraryHasPages() = test {
        addLargeBook()
        add("Second")
        val friend = friend("bob", "ann").id
        person("bob") {
            val pages = mutableListOf(visits.firstPage(friend, Wing.BOOKS))
            while (true) pages += visits.nextPage(friend, Wing.BOOKS, pages.last().nextPage ?: break)
            assertTrue(pages.size in 3..6, "${pages.size}")
            assertEquals(1, pages.map { it.version }.toSet().size)
            assertEquals(2, pages.first().room?.itemCount)
            assertTrue(pages.drop(1).all { it.room == null })
            val reads = pages.flatMap { page -> page.continuedReads + page.items.flatMap { it.reads } }
            val visit = visits.visit(friend)
            assertEquals(visit.library?.items?.flatMap { it.reads }, reads)
            assertEquals(52, reads.size)
            assertEquals(listOf("Large", "Second"), visit.library?.items?.map { it.record.title })
            // The same request again, for example after a lost answer.
            val again = visits.nextPage(friend, Wing.BOOKS, assertNotNull(pages.first().nextPage))
            assertEquals(pages[1].copy(nextPage = null), again.copy(nextPage = null))
        }
    }

    /** The room is usable before the last page. A later page only adds books and reads, so no book changes its place. */
    @Test
    fun eachPartKeepsThePlacesOfTheLastOne() = test {
        add("First")
        addLargeBook()
        repeat(3) { add("Later $it") }
        add("Wish", isOnCart = true)
        val friend = friend("bob", "ann").id
        val steps = mutableListOf<VisitStep>()
        val parts = mutableListOf<VisitPart>()
        val before = Clock.System.now()
        val room = person("bob") {
            visits.visit(friend) {
                steps += it
                parts += assertNotNull(it.part())
            }
        }.library
        assertTrue(parts.size >= 3, "${parts.size}")
        assertEquals(room, parts.last().library)
        assertNull(parts.last().growing)
        assertEquals(parts.indices.map { it + 1 }, steps.map { it.pages })
        assertEquals(6 to 6, steps.last().run { books to bookCount })
        assertTrue(steps.first().sentAt >= before && steps.zipWithNext().all { (first, next) -> first.sentAt <= next.sentAt })
        for ((first, next) in parts.zipWithNext()) {
            assertNotNull(first.growing)
            // The reads of the last book continue on the next page, so this book isn't there yet.
            assertEquals(first.library.items, next.library.items.take(first.library.items.size))
            for ((shelf, later) in first.library.shelves.zip(next.library.shelves)) {
                assertEquals(shelf.id to shelf.itemIds, later.id to later.itemIds.take(shelf.itemIds.size))
            }
        }
        assertTrue(parts.dropLast(1).any { it.library.items.isNotEmpty() })
    }

    @Test
    fun aChangeBetweenTwoPagesStartsTheVisitAgain() = test {
        addLargeBook()
        add("Second")
        val friend = friend("bob", "ann").id
        val real = person("bob") { visits }
        var isChanged = false
        // No delegation: it would also replace the function that the test calls.
        val changing = object : VisitApi {
            override suspend fun firstPage(friendId: String, wing: Wing, knownVersion: String?) = real.firstPage(friendId, wing, knownVersion)
            override suspend fun copyCover(friendId: String, itemId: String) = real.copyCover(friendId, itemId)
            override suspend fun nextPage(friendId: String, wing: Wing, page: String): VisitPage {
                if (!isChanged) add("Third")
                isChanged = true
                return person("bob") { real.nextPage(friendId, wing, page) }
            }
        }
        val starts = mutableListOf<Int>()
        val visit = person("bob") { changing.visit(friend) { starts += it.start } }
        assertEquals(listOf("Large", "Second", "Third"), visit.library?.items?.map { it.record.title })
        assertEquals(1, starts.count { it == 1 })
        assertEquals(setOf(1, 2), starts.toSet())
    }

    /** Each page checks the friendship and the version again. */
    @Test
    fun eachPageHasTheChecksOfTheFirstOne() = test {
        addLargeBook()
        val second = add("Second")
        befriend("ann", "cat")
        val friend = friend("bob", "ann").id
        val page = person("bob") { assertNotNull(visits.firstPage(friend, Wing.BOOKS).nextPage) }
        val other = friend("cat", "ann").id
        assertError(409, ApiErrorCode.FRIEND_LIBRARY_CHANGED) { person("cat") { visits.nextPage(other, Wing.BOOKS, page) } }
        assertError(409, ApiErrorCode.FRIEND_LIBRARY_CHANGED) { person("bob") { visits.nextPage(friend, Wing.BOOKS, "wrong") } }
        assertError(404, ApiErrorCode.NOT_FRIENDS) { person("cat") { visits.nextPage(friend, Wing.BOOKS, page) } }

        // A change of a hidden book is invisible.
        hide(add("Hidden"))
        person("bob") { visits.nextPage(friend, Wing.BOOKS, page) }
        hide(second)
        assertError(409, ApiErrorCode.FRIEND_LIBRARY_CHANGED) { person("bob") { visits.nextPage(friend, Wing.BOOKS, page) } }

        val own = friend("ann", "bob").id
        person("ann") { friends.removeFriend(own) }
        for (text in listOf(page, "wrong")) assertError(404, ApiErrorCode.NOT_FRIENDS) { person("bob") { visits.nextPage(friend, Wing.BOOKS, text) } }
    }

    @Test
    fun visitLeavesNoTraceForTheOwner() = test {
        add("First")
        val library = person("ann") { library.getLibrary() }
        val friends = friendsOf("ann")
        room()
        assertEquals(library, person("ann") { this.library.getLibrary() })
        assertEquals(friends, friendsOf("ann"))
    }

    // Hidden books.

    /** The most important rule: a hidden book and a deleted book give the same answer. */
    @Test
    fun hiddenBookLooksLikeDeletedBook() = test {
        val items = listOf("A", "B", "C", "D").map { add(it, review = "Review of $it") }
        val wishes = listOf("X", "Y").map { add(it, isOnCart = true) }
        val status = person("ann") {
            val shelf = library.createShelf("Secret", index = 1).shelfId
            library.moveItem(items[3], ItemTarget(ItemPlace.OnShelf(shelf), 0))
            library.createCustomStatus(CustomStatusRequest("Lent", "#112233")).statusId
        }
        val hidden = listOf(items[1], items[3], wishes[0])
        person("ann") { library.setStatus(items[1], StatusRef.Custom(status)) }
        for (id in hidden) hide(id)
        val withHidden = visit()

        for (id in hidden) person("ann") { library.deleteItem(id) }
        assertEquals(visit(), withHidden)

        val room = assertNotNull(withHidden.library)
        assertEquals(listOf(listOf(items[0], items[2]), emptyList()), room.shelves.map { it.itemIds })
        assertEquals(listOf("My books", "Secret"), room.shelves.map { it.name })
        assertEquals(listOf(wishes[1]), room.cart)
        assertEquals(emptyList(), room.customStatuses)
        assertEquals(listOf("A", "C", "Y"), room.items.map { it.record.title })
    }

    @Test
    fun changeOfHiddenBookIsInvisible() = test {
        val book = add("Hidden")
        val other = add("Visible")
        hide(book)
        val before = visit()
        person("ann") {
            val shelf = library.getLibrary().shelves.first().id
            library.addRead(book, ReadRequest("2025", ratingQuarters = 4, review = "No"))
            library.setOpinion(book, OpinionRequest(4, "No"))
            library.moveItem(book, ItemTarget(ItemPlace.OnShelf(shelf), 1))
            library.moveItem(book, ItemTarget(ItemPlace.OnShelf(shelf), 0))
        }
        hide(add("Added and hidden"))
        assertEquals(before, visit())
        assertEquals(VisitResponse(before.version), visit(before.version))
        assertEquals(listOf(other), before.library?.items?.map { it.id })
    }

    // Books in the crate.

    private suspend fun crate(vararg itemIds: String) = person("ann") {
        for (id in itemIds) library.putInCrate(id, library.getLibrary().crate.map { it.item.id })
    }

    private suspend fun emptyCrate(vararg itemIds: String) = person("ann") { library.emptyCrate(itemIds.toList()) }

    /** A book in the crate, a hidden book, a deleted book, and a book that never was there give the same answers. */
    @Test
    fun aBookInTheCrateLooksLikeADeletedBook() = test {
        val items = listOf("A", "B", "C", "D").map { add(it, review = "Review of $it") }
        val wishes = listOf("X", "Y").map { add(it, isOnCart = true) }
        person("ann") {
            val status = library.createCustomStatus(CustomStatusRequest("Lent", "#112233")).statusId
            library.setStatus(items[1], StatusRef.Custom(status))
            library.setPrivateNotes(items[1], PrivateNotesRequest("Mine"))
        }
        val before = visit()
        crate(items[1], wishes[0])
        val withCrate = visit()
        assertNotEquals(before.version, withCrate.version)
        for (hidden in listOf(true, false)) assertError(409, ApiErrorCode.ITEM_NOT_IN_LIBRARY, ApiErrorReason.ITEM_IN_CRATE) { hide(items[1], hidden) }
        val room = assertNotNull(withCrate.library)
        assertEquals(listOf(items[0], items[2], items[3]), room.shelves.single().itemIds)
        assertEquals(listOf(wishes[1]), room.cart)
        assertEquals(emptyList(), room.customStatuses)
        assertEquals(listOf("A", "C", "D", "Y"), room.items.map { it.record.title })
        assertEquals(3, person("ann") { sharing.getSharing() }.reviewCount)

        emptyCrate(items[1], wishes[0])
        assertEquals(withCrate, visit())
        assertEquals(VisitResponse(withCrate.version), visit(withCrate.version))

        // Back on its shelf, a book looks as before.
        val now = visit()
        crate(items[2])
        person("ann") { library.moveItem(items[2], assertNotNull(library.getLibrary().crate.single().from)) }
        assertEquals(now, visit())
    }

    /** The friend sees the shelves and the statuses, but not what the owner removed, and not that the owner can bring it back. */
    @Test
    fun removedThingsLeaveNoTrace() = test {
        val book = add("A")
        add("B")
        val (shelf, other, status) = person("ann") {
            val other = library.getLibrary().shelves.single().id
            val shelf = library.createShelf("Old shelf name", 0).shelfId
            library.moveItem(book, ItemTarget(ItemPlace.OnShelf(shelf), 0))
            val status = library.createCustomStatus(CustomStatusRequest("Old status name", "#112233")).statusId
            library.setStatus(book, StatusRef.Custom(status))
            Triple(shelf, other, status)
        }
        person("ann") {
            library.deleteShelf(shelf, other)
            library.deleteCustomStatus(status, BuiltInStatus.FINISHED)
        }
        val kept = visit()
        assertFalse("Old" in kept.toString())
        assertEquals(listOf(other), assertNotNull(kept.library).shelves.map { it.id })
        val (label, cut) = person("ann") { library.getLibrary().run { oldShelves.single().id to cutStatuses.single().id } }
        assertFalse(label in kept.toString() || cut in kept.toString())
        person("ann") {
            library.deleteOldShelf(label, listOf(label))
            library.deleteCutStatus(cut, listOf(cut))
        }
        assertEquals(VisitResponse(kept.version), visit(kept.version))
    }

    /** The visit reads one page after the other while the owner puts books away. */
    @Test
    fun aBookGoesIntoTheCrateDuringAVisit() = test {
        addLargeBook()
        val second = add("Second")
        val hidden = add("Hidden").also { hide(it) }
        val friend = friend("bob", "ann").id
        val page = person("bob") { assertNotNull(visits.firstPage(friend, Wing.BOOKS).nextPage) }
        // Nobody saw this book, so its way into the crate and out of it changes nothing.
        crate(hidden)
        person("bob") { visits.nextPage(friend, Wing.BOOKS, page) }
        emptyCrate(hidden)
        person("bob") { visits.nextPage(friend, Wing.BOOKS, page) }

        crate(second)
        assertError(409, ApiErrorCode.FRIEND_LIBRARY_CHANGED) { person("bob") { visits.nextPage(friend, Wing.BOOKS, page) } }
        val next = person("bob") { assertNotNull(visits.firstPage(friend, Wing.BOOKS).nextPage) }
        emptyCrate(second)
        person("bob") { visits.nextPage(friend, Wing.BOOKS, next) }
        assertEquals(listOf("Large"), room().items.map { it.record.title })
    }

    @Test
    fun hidesAndShowsOneBook() = test {
        val book = add("Book")
        val before = person("ann") { library.getLibrary() }
        val change = hide(book)
        assertEquals(before.revision + 1, change.revision)
        assertTrue(change.items.single().hidden)
        val item = person("ann") { library.getLibrary() }.items.single()
        assertEquals(before.items.single().copy(hidden = true), item)

        assertEquals(emptyList(), room().items)
        assertEquals(false, hide(book, hidden = false).items.single().hidden)
        assertEquals(1, room().items.size)
        assertError(404, ApiErrorCode.NOT_FOUND) { person("bob") { sharing.setHidden(book, true) } }
        assertError(404, ApiErrorCode.NOT_FOUND) { hide("wrong") }
    }

    @Test
    fun hiddenBookStaysHiddenAfterMove() = test {
        val wish = add("Wish", isOnCart = true)
        hide(wish)
        person("ann") {
            val shelf = library.getLibrary().shelves.first().id
            library.moveItem(wish, ItemTarget(ItemPlace.OnShelf(shelf), 0))
        }
        assertEquals(emptyList(), room().items)
    }

    // The switches.

    @Test
    fun switchesStartOnAndUnreviewed() = test(isReviewed = false) {
        add("A", review = "Good")
        hide(add("B", review = "Hidden"))
        val start = person("ann") { sharing.getSharing() }
        assertEquals(SharingSettings(SharingSwitches.DEFAULT, reviewed = false, listOf(WingSharing(Wing.BOOKS, isShared = true)), reviewCount = 1), start)

        val revision = person("ann") { library.getLibrary() }.revision
        val saved = switches(SharingSwitches.DEFAULT)
        assertEquals(start.copy(reviewed = true), saved)
        assertEquals(saved, person("ann") { sharing.getSharing() })
        // A new account has no letter about the friends, and the call changes nothing.
        assertEquals(saved, person("ann") { sharing.removeFriendsLetter() })
        assertEquals(revision, person("ann") { library.getLibrary() }.revision)
        assertEquals(false, person("bob") { sharing.getSharing() }.reviewed)
    }

    @Test
    fun eachSwitchRemovesItsData() = test {
        val book = add("A", review = "Good")
        person("ann") { library.addRead(book, ReadRequest("2025", ratingQuarters = 36)) }
        add("Wish", isOnCart = true)
        val all = SharingSwitches.DEFAULT
        suspend fun reads() = room().items.first().reads

        switches(all.copy(showRatings = false))
        assertEquals(listOf(VisitedRead("2025"), VisitedRead("2024-05", review = "Good")), reads())
        switches(all.copy(showReviews = false))
        assertEquals(listOf(VisitedRead("2025", 36), VisitedRead("2024-05", 29)), reads())
        // The reads keep their order.
        switches(all.copy(showDates = false))
        assertEquals(listOf(VisitedRead(ratingQuarters = 36), VisitedRead(ratingQuarters = 29, review = "Good")), reads())

        switches(all.copy(showWishlist = false))
        val room = room()
        assertNull(room.cart)
        assertEquals(listOf("A"), room.items.map { it.record.title })
        switches(all)
        assertEquals(1, room().cart?.size)
    }

    /** The ratings and the reviews have their own switch. With no visible value, a friend can't tell that the opinion exists. */
    @Test
    fun eachSwitchRemovesItsPartOfAnOpinion() = test {
        val book = add("A")
        suspend fun set(quarters: Int?, review: String?) = person("ann") { library.setOpinion(book, OpinionRequest(quarters, review)) }
        val all = SharingSwitches.DEFAULT
        val none = visit()
        set(17, "Too slow")
        val both = visit(none.version)
        assertEquals(VisitedOpinion(17, "Too slow"), both.library?.items?.single()?.opinion)
        set(18, "Too slow")
        assertNotEquals(both.version, visit().version)

        switches(all.copy(showRatings = false))
        val withoutRating = visit()
        assertEquals(VisitedOpinion(review = "Too slow"), withoutRating.library?.items?.single()?.opinion)
        set(19, "Too slow")
        assertEquals(withoutRating, visit())
        switches(all.copy(showReviews = false))
        assertEquals(VisitedOpinion(19), room().items.single().opinion)

        switches(all.copy(showRatings = false, showReviews = false))
        val hidden = visit()
        assertNull(hidden.library?.items?.single()?.opinion)
        set(null, null)
        assertEquals(hidden, visit())
        // The same for each switch alone, when the opinion has only the value of this switch.
        switches(all.copy(showRatings = false))
        val noOpinion = visit()
        set(17, null)
        assertEquals(noOpinion, visit())
        switches(all.copy(showReviews = false))
        set(null, null)
        val noReview = visit()
        set(null, "Too slow")
        assertEquals(noReview, visit())
        switches(all)
        set(null, null)
        assertEquals(none, visit())
    }

    /** A friend gets the same answer with private notes and without them, also for a hidden book and for a book on the cart. */
    @Test
    fun privateNotesLeaveNoTrace() = test {
        val books = listOf(add("A", review = "Good"), add("B", isOnCart = true), add("C"))
        hide(books[2])
        val before = visit()
        val settings = person("ann") { sharing.getSharing() }
        for (text in listOf("Canarynotes", "Canarynotes 2", null)) {
            person("ann") { for (book in books) library.setPrivateNotes(book, PrivateNotesRequest(text)) }
            assertEquals(text, person("ann") { library.getLibrary() }.items.map { it.privateNotes }.distinct().single())
            assertEquals(before, visit())
            assertEquals(VisitResponse(before.version), visit(before.version))
            assertEquals(settings, person("ann") { sharing.getSharing() })
        }
    }

    /** A friend gets the same answer with a crossed-out line and after it is rubbed out (P-125). Before both, crossing out looks like a delete. */
    @Test
    fun aCrossedOutLineLeavesNoTrace() = test {
        val book = add("A", review = "Good")
        val before = visit()
        val settings = person("ann") { sharing.getSharing() }
        person("ann") {
            val status = checkNotNull(library.getLibrary().items.single { it.id == book }.status)
            library.setOpinion(book, OpinionRequest(8, "Canaryline"))
            library.addRead(book, ReadRequest("2024", 8, "Canaryline"))
            library.setPrivateNotes(book, PrivateNotesRequest("Canaryline"))
            library.setStatus(book, status)
        }
        assertNotEquals(before.version, visit().version)
        val lines = person("ann") {
            library.setOpinion(book, OpinionRequest())
            library.crossOutRead(library.getLibrary().items.single { it.id == book }.reads.single { it.review == "Canaryline" }.id)
            library.setPrivateNotes(book, PrivateNotesRequest(text = null))
            library.getLibrary().items.single { it.id == book }.crossedOut
        }
        assertEquals(3, lines.size)
        assertEquals(before, visit())
        assertEquals(settings, person("ann") { sharing.getSharing() })
        for (line in lines) {
            person("ann") { library.rubOutLine(line.id) }
            assertEquals(before, visit())
            assertEquals(VisitResponse(before.version), visit(before.version))
        }
    }

    @Test
    fun countsTheReviewOfAnOpinion() = test {
        val book = add("A", review = "Good")
        person("ann") { library.setOpinion(book, OpinionRequest(16, "Slow")) }
        assertEquals(2, person("ann") { sharing.getSharing() }.reviewCount)
        hide(book)
        assertEquals(0, person("ann") { sharing.getSharing() }.reviewCount)
    }

    @Test
    fun aMissingDateLooksLikeAHiddenDate() = test {
        val book = add("A", review = "Good")
        val read = person("ann") { library.getLibrary() }.items.first { it.id == book }.reads.single().id
        suspend fun setDate(date: String?) = person("ann") {
            val old = library.getLibrary().items.first { it.id == book }.reads.single()
            library.updateRead(read, UpdateReadRequest(ReadRequest(date, 29, "Good"), ReadRequest(old.date, old.ratingQuarters, old.review)))
        }

        val dated = visit()
        setDate(null)
        val undated = visit(dated.version)
        assertNotEquals(dated.version, undated.version)
        assertEquals(listOf(VisitedRead(ratingQuarters = 29, review = "Good")), undated.library?.items?.single()?.reads)

        switches(SharingSwitches.DEFAULT.copy(showDates = false))
        val hidden = visit()
        assertEquals(undated.library, hidden.library)
        for (date in listOf("2024-05", "2025", null)) {
            setDate(date)
            assertEquals(hidden, visit())
        }
        switches(SharingSwitches.DEFAULT)
        assertEquals(undated, visit())
    }

    @Test
    fun invisibleSwitchKeepsVersion() = test {
        add("A")
        val version = visit().version
        // No review exists, so the friend can't see the change.
        switches(SharingSwitches.DEFAULT.copy(showReviews = false))
        assertEquals(VisitResponse(version), visit(version))
        // The books have no progress.
        switches(SharingSwitches.DEFAULT.copy(showProgress = false))
        assertEquals(VisitResponse(version), visit(version))
    }

    // The rooms that friends see.

    /** Bob gets the same answer for a closed room and for a room that the owner never opened. */
    @Test
    fun aClosedRoomIsAsOneThatIsNotOpened() = test {
        val book = add("A", review = "Good")
        add("Wish", isOnCart = true)
        person("ann") { wings.openWing(Wing.GAMES) }
        val open = visit()
        person("cat") { auth.register(RegisterRequest("dan", "correct horse", "ANN")) }
        person("dan") {
            sharing.setSwitches(SharingSwitches.DEFAULT)
            wings.openWing(Wing.GAMES)
        }
        befriend("dan", "bob")
        val dan = friend("bob", "dan").id

        val closedSettings = person("ann") { sharing.setWingShared(Wing.BOOKS, false) }
        assertEquals(0, closedSettings.reviewCount)
        val closed = visit()
        assertEquals(person("bob") { visits.visit(dan) }, closed)
        assertEquals(closed, visit(open.version))
        assertEquals(emptyList(), closed.library?.shelves)
        assertEquals(emptyList(), closed.library?.items)
        val ann = friend("bob", "ann").id
        val noCover = assertFailsWith<GatewayException> { person("bob") { visits.copyCover(ann, book) } }
        val unknown = assertFailsWith<GatewayException> { person("bob") { visits.copyCover(ann, "unknown") } }
        assertEquals(unknown.status to unknown.error, noCover.status to noCover.error)

        // A change in the closed room leaves no trace.
        add("B", review = "Bad")
        assertEquals(closed, visit())
        assertEquals(VisitResponse(closed.version), visit(closed.version))

        val opened = person("ann") { sharing.setWingShared(Wing.BOOKS, true) }
        assertEquals(2, opened.reviewCount)
        assertEquals(listOf("A", "B", "Wish"), room().items.map { it.record.title })
    }

    /** The server has this rule, and not only the app: until Ann confirms "What friends see", Bob gets the answer of a closed room (P-163). */
    @Test
    fun showsNoRoomBeforeTheOwnerConfirmsTheCard() = test(isReviewed = false) {
        val book = add("A", review = "Good")
        add("Wish", isOnCart = true)
        val ann = friend("bob", "ann").id
        val unreviewed = visit()
        assertEquals(0, assertNotNull(unreviewed.library).run { items.size + shelves.size })
        assertNull(unreviewed.library?.cart)
        val noCover = assertFailsWith<GatewayException> { person("bob") { visits.copyCover(ann, book) } }
        val unknown = assertFailsWith<GatewayException> { person("bob") { visits.copyCover(ann, "unknown") } }
        assertEquals(unknown.status to unknown.error, noCover.status to noCover.error)
        // The answer of a call about one room isn't a confirmation.
        for (isShared in listOf(false, true)) {
            assertFalse(person("ann") { sharing.setWingShared(Wing.BOOKS, isShared) }.reviewed)
            assertEquals(unreviewed, visit())
        }

        switches(SharingSwitches.DEFAULT.copy(showReviews = false))
        val opened = assertNotNull(visit(unreviewed.version).library)
        assertEquals(listOf("A", "Wish"), opened.items.map { it.record.title })
        assertNull(opened.items.first().reads.single().review)
        person("ann") { sharing.setWingShared(Wing.BOOKS, false) }
        assertEquals(unreviewed, visit())
    }

    // The positions.

    /** A stack without its hidden item looks as a stack that never had it. */
    @Test
    fun showsThePositionsAndNoHiddenItemOfAStack() = test {
        val items = listOf("Bottom", "Middle", "Top", "Beside", "Front", "Spine").map { add(it) }
        val (bottom, middle, top, beside, front) = items
        val shelf = ItemPlace.OnShelf(person("ann") { library.getLibrary() }.shelves.first().id)
        person("ann") {
            library.moveItem(bottom, ItemTarget(shelf, 0, ItemPose.NewStack))
            library.moveItem(middle, ItemTarget(shelf, 1, ItemPose.StackOf(bottom)))
            library.moveItem(top, ItemTarget(shelf, 2, ItemPose.StackOf(middle)))
            library.moveItem(beside, ItemTarget(shelf, 3, ItemPose.NewStack))
            library.moveItem(front, ItemTarget(shelf, 4, ItemPose.FaceOut))
        }
        suspend fun poses() = room().items.associate { it.record.title to it.pose }
        val all = mapOf(
            "Bottom" to VisitedPose.LYING, "Middle" to VisitedPose.ON_ITEM_BEFORE, "Top" to VisitedPose.ON_ITEM_BEFORE,
            "Beside" to VisitedPose.LYING, "Front" to VisitedPose.FACE_OUT, "Spine" to VisitedPose.STANDING,
        )
        assertEquals(all, poses())

        hide(middle)
        assertEquals(all - "Middle", poses())
        hide(middle, hidden = false)
        hide(bottom)
        assertEquals(all - "Bottom" + ("Middle" to VisitedPose.LYING), poses())
        val hidden = visit()
        person("ann") { library.deleteItem(bottom) }
        assertEquals(hidden, visit())
    }

    // The trays of the wishlist (P-243).

    /** The friend sees each gap of the owner, and the answer is the same for a hidden book and for one that the owner took away. */
    @Test
    fun aGapDoesNotTellWhyItIsThere() = test {
        val (first, secret, last) = listOf("First", "Secret", "Last").map { add(it, isOnCart = true) }
        person("ann") {
            library.moveItem(last, ItemTarget(ItemPlace.Cart, 2, tray = ItemTray(1)))
            library.moveItem(last, ItemTarget(ItemPlace.Cart, 2, tray = ItemTray(2)))
            library.moveItem(secret, ItemTarget(ItemPlace.Cart, 1, tray = ItemTray(1)))
        }
        suspend fun trays() = room().items.map { it.id to it.tray }
        assertEquals(listOf(first to 0, secret to 1, last to 2), trays())
        hide(secret)
        assertEquals(listOf(first to 0, last to 2), trays())
        val hidden = visit()
        person("ann") { library.removeItem(secret) }
        assertEquals(hidden, visit())
    }

    // The copy to the own wishlist.

    private suspend fun copy(book: VisitedItem): CopyResult {
        val friend = friend("bob", "ann").id
        return person("bob") { WishlistCopy(books, library, visits).copy(friend, book, library.getLibrary()) }
    }

    @Test
    fun copiesManualBookAsText() = test {
        add("Family recipes", review = "Private")
        val before = person("ann") { library.getLibrary() }
        val added = assertIs<CopyResult.Added>(copy(room().items.single())).response

        val own = person("bob") { library.getLibrary() }
        assertEquals(listOf(added.itemId), own.cart)
        assertEquals("Family recipes" to listOf("Author"), own.editions.single().let { it.title to it.authors })
        assertNull(own.editions.single().cover)
        assertEquals(0, own.items.single().reads.size)
        assertNotEquals(before.editions.single().id, own.editions.single().id)
        assertEquals(before, person("ann") { library.getLibrary() })

        assertEquals(CopyResult.AlreadyInLibrary, copy(room().items.single()))
        assertEquals(1, person("bob") { library.getLibrary() }.items.size)
    }

    @Test
    fun copiesOntoAnOwnShelf() = test {
        add("Family recipes")
        add("Travel diary")
        val friend = friend("bob", "ann").id
        val visited = room().items
        val shelf = person("bob") { library.getLibrary() }.shelves.single().id
        for (book in visited) person("bob") {
            val target = ItemTarget(ItemPlace.OnShelf(shelf), 0)
            assertIs<CopyResult.Added>(WishlistCopy(books, library, visits).copy(friend, book, library.getLibrary(), target))
        }
        val own = person("bob") { library.getLibrary() }
        assertEquals(emptyList(), own.cart)
        val titles = own.shelves.single().itemIds.map { id -> own.editions.single { edition -> edition.id == own.items.single { it.id == id }.recordId }.title }
        assertEquals(listOf("Travel diary", "Family recipes"), titles)
        assertEquals(setOf(StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED)), own.items.map { it.status }.toSet<StatusRef?>())
        // The shelf doesn't exist. The catalog has the edition, and the next try needs only the place.
        person("bob") { library.deleteItem(own.items.first().id) }
        val book = visited.first { it.record.title == own.editions.single { edition -> edition.id == own.items.first().recordId }.title }
        person("bob") {
            val copy = WishlistCopy(books, library, visits)
            val failed = assertIs<CopyResult.NotPlaced>(copy.copy(friend, book, library.getLibrary(), ItemTarget(ItemPlace.OnShelf("wrong"), 0)))
            assertIs<CopyResult.Added>(copy.place(failed.edition, library.getLibrary()))
        }
        assertEquals(1, person("bob") { library.getLibrary() }.cart.size)
    }

    /** The opinion and the private notes are the ones of the friend. */
    @Test
    fun aCopyNeverHasAnOpinionOrPrivateNotes() = test {
        val manual = add("Family recipes")
        val public = person("ann") {
            val edition = books.lookup(PUBLIC_ISBN)
            library.addItem(edition.id, ItemTarget(ItemPlace.OnShelf(library.getLibrary().shelves.first().id), 0)).itemId
        }
        person("ann") {
            for (item in listOf(manual, public)) {
                library.setOpinion(item, OpinionRequest(17, "Slow"))
                library.setPrivateNotes(item, PrivateNotesRequest("Mine"))
            }
        }
        val visited = room().items
        assertEquals(2, visited.count { it.opinion == VisitedOpinion(17, "Slow") })
        for (book in visited) {
            val copy = assertIs<CopyResult.Added>(copy(book)).response
            assertNull(copy.change.items.single { it.id == copy.itemId }.opinion)
        }
        val own = person("bob") { library.getLibrary() }
        assertEquals(2, own.cart.size)
        assertTrue(own.items.all { it.opinion == null && it.privateNotes == null && it.reads.isEmpty() })
    }

    @Test
    fun copiesPublicBookFromItsSource() = test {
        val edition = person("ann") {
            books.lookup(PUBLIC_ISBN).also {
                library.addItem(it.id, ItemTarget(ItemPlace.OnShelf(library.getLibrary().shelves.first().id), 0))
            }
        }
        val visited = room().items.single()
        assertEquals(edition.sourceKey, assertIs<VisitedEdition>(visited.record).sourceKey?.key)
        assertIs<CopyResult.Added>(copy(visited))
        assertEquals(edition, person("bob") { library.getLibrary() }.editions.single())
        assertEquals(CopyResult.AlreadyInLibrary, copy(visited))
    }

    /** The owner can choose the parts and change the picture later. The friend never gets a part of a picture that isn't there any more. */
    @Test
    fun showsThePartsOnlyOfTheCurrentCover() = test {
        val (standing, lying) = CoverCrop(10, 20, 30) to CoverCrop(1, 2, 3)
        val title = "Family recipes"
        val (book, cover) = person("ann") {
            val cover = books.uploadCover(Base64.decode(PNG), "image/png").key
            val edition = books.createManual(ManualBookRequest(title, coverKey = cover)).id
            val item = library.addItem(edition, ItemTarget(ItemPlace.OnShelf(library.getLibrary().shelves.first().id), 0)).itemId
            library.setCoverCrops(item, SetCoverCropsRequest(CoverCrops(cover, standing, lying)))
            edition to cover
        }
        suspend fun parts() = room().items.single().let { it.standingCrop to it.lyingCrop }
        assertEquals(standing to lying, parts())
        person("ann") { books.updateManual(book, ManualBookRequest(title)) }
        assertEquals(null to null, parts())
        person("ann") { books.updateManual(book, ManualBookRequest(title, coverKey = cover)) }
        assertEquals(standing to lying, parts())
    }

    /** The copy has an own picture. It stays when the friend removes the book. */
    @Test
    fun copiesCoverOfManualBook() = test {
        val item = person("ann") {
            val cover = books.uploadCover(Base64.decode(PNG), "image/png")
            val edition = books.createManual(ManualBookRequest("Family recipes", coverKey = cover.key))
            library.addItem(edition.id, ItemTarget(ItemPlace.OnShelf(library.getLibrary().shelves.first().id), 0)).itemId
        }
        val visited = room().items.single()
        assertEquals(false, assertIs<CopyResult.Added>(copy(visited)).isCoverMissing)
        val own = person("bob") { library.getLibrary() }.editions.single()
        assertEquals(BookSource.MANUAL, own.source)
        assertEquals(visited.record.cover?.let { it.width to it.height }, own.cover?.let { it.width to it.height })

        // No other user finds the copy.
        assertEquals(emptyList(), person("cat") { books.search("Family recipes") })

        val friend = friend("bob", "ann").id
        assertError(404, ApiErrorCode.NOT_FOUND) { person("bob") { visits.copyCover(friend, "wrong") } }
        assertError(404, ApiErrorCode.NOT_FOUND) { person("bob") { visits.copyCover("wrong", item) } }
        suspend fun answer(id: String) =
            assertFailsWith<GatewayException> { person("bob") { visits.copyCover(friend, id) } }.let { it.status to it.error }
        val unknown = answer("wrong")
        person("ann") { sharing.setHidden(item, true) }
        assertEquals(unknown, answer(item))
        person("ann") { sharing.setHidden(item, false) }
        crate(item)
        assertEquals(unknown, answer(item))
        emptyCrate(item)
        assertEquals(unknown, answer(item))
        assertEquals(own, person("bob") { library.getLibrary() }.editions.single())
    }

    @Test
    fun copyOutlivesFriendship() = test {
        add("Family recipes")
        copy(room().items.single())
        val friend = friend("bob", "ann").id
        person("bob") { friends.removeFriend(friend) }
        assertEquals(1, person("bob") { library.getLibrary() }.cart.size)
    }

    private companion object {
        /** A book that the sources of each implementation have. */
        const val PUBLIC_ISBN = "9780140328721"

        /** One pixel. */
        const val PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    }
}
