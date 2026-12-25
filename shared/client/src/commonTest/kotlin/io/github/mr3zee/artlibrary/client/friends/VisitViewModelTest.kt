package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.FriendCondition
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.library.BookcaseState
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.client.library.PlacedBook
import io.github.mr3zee.artlibrary.client.library.ReadOnlyBookViewModel
import io.github.mr3zee.artlibrary.client.library.ReadOnlyBookcaseViewModel
import io.github.mr3zee.artlibrary.client.library.StoredLibrary
import io.github.mr3zee.artlibrary.client.memory.DemoFriends
import io.github.mr3zee.artlibrary.client.memory.largeRoom
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

@OptIn(ExperimentalCoroutinesApi::class)
class VisitViewModelTest {
    private val FriendsRoom.phase get() = session.visit.visit.value.phase
    private val FriendsRoom.friendLibrary get() = session.visit.state.value.library

    private fun FriendsRoom.bookcase() = ReadOnlyBookcaseViewModel(session.visit, dispatcher).apply { subscribe {} }
    private fun FriendsRoom.book() = ReadOnlyBookViewModel(session.visit, dispatcher).apply { subscribe {} }

    private fun BookcaseState.books(): Map<String, Pair<Any, PlacedBook>> =
        (shelves + cart).flatMap { row -> row.books.map { it.face.itemId to (row.place to it) } }.toMap()

    /** A friend with [books] books. */
    private suspend fun FriendsRoom.large(books: Int = 1_800, address: String = "bea@large.example"): String {
        others.addUser(address, "Bea", largeRoom("Bea", books))
        return befriend(address)
    }

    @Test
    fun opensTheRoomAndGoesHome() = roomTest(DemoFriends.EACH_STATE) { room ->
        val model = room.visit()
        val bookcase = room.bookcase()
        val book = room.book()
        val id = room.idOf(KIM)
        val gate = room.api.stop("firstPage")
        model.start(id)
        assertEquals(VisitPhase.Waiting to VisitHost(id, KIM, "Kim"), model.state.value.run { phase to host })
        gate.complete(Unit)
        runCurrent()
        assertEquals(VisitPhase.Open, model.state.value.phase)
        assertEquals(1.0, model.state.value.progress?.share)
        val first = bookcase.state.value.shelves.first { it.books.isNotEmpty() }.books.first().face.itemId
        book.pullOut(first)
        assertEquals(first, book.state.value.book?.itemId)

        model.leave()
        assertEquals(VisitPhase.Home to null, model.state.value.run { phase to host })
        assertEquals(StoredLibrary(), room.session.visit.state.value)
        assertTrue(bookcase.state.value.shelves.isEmpty())
        assertNull(book.state.value.book)
        assertNull(room.session.visit.item(first))
        // No request goes to the friend after the end.
        val pages = room.api.count("firstPage")
        advanceTimeBy(60.minutes)
        assertEquals(pages, room.api.count("firstPage"))
    }

    /** P-037: a book never changes its place without the user, also in the room of a friend. */
    @Test
    fun noBookMovesWhileTheRoomLoads() = roomTest { room ->
        val model = room.visit()
        val id = room.large()
        val bookcase = room.bookcase()
        var gate = room.api.stop("nextPage")
        model.start(id)
        var shown = bookcase.state.value.books()
        assertTrue(shown.size > 250)
        var steps = 0
        while (model.state.value.phase == VisitPhase.Loading) {
            val progress = model.state.value.progress!!
            assertEquals(++steps, progress.pages)
            assertTrue(progress.share > 0 && progress.share < 1 && progress.books < progress.bookCount)
            assertEquals(Loading.Running, bookcase.state.value.loading)
            val old = gate
            gate = room.api.stop("nextPage")
            old.complete(Unit)
            runCurrent()
            val next = bookcase.state.value.books()
            assertTrue(next.size > shown.size)
            for ((itemId, place) in shown) {
                assertEquals(place, next[itemId])
                assertSame(place.second.face, next.getValue(itemId).second.face)
            }
            shown = next
        }
        assertTrue(steps >= 4)
        assertEquals(VisitPhase.Open, model.state.value.phase)
        assertEquals(room.friendLibrary!!.items.size, shown.size)
    }

    @Test
    fun aChangeDuringTheLoadStartsAgain() = roomTest { room ->
        val id = room.large(700)
        room.others.changeDuringVisits("large.example", times = 1)
        val model = room.visit()
        model.start(id)
        assertEquals(VisitPhase.Open to 2, model.state.value.run { phase to progress?.start })
    }

    @Test
    fun aSecondVisitEndsTheFirst() = roomTest(DemoFriends.EACH_STATE) { room ->
        val model = room.visit()
        val bea = room.idOf("bea@large.example")
        val kim = room.idOf(KIM)
        room.api.ignoresCancellation = true
        val gate = room.api.stop("nextPage")
        model.start(bea)
        assertEquals(VisitPhase.Loading, model.state.value.phase)
        model.start(kim)
        assertEquals(kim to VisitPhase.Open, model.state.value.run { host?.friendId to phase })
        val library = room.friendLibrary
        gate.complete(Unit)
        runCurrent()
        assertEquals(kim, model.state.value.host?.friendId)
        assertSame(library, room.friendLibrary)
        assertEquals(1, room.api.count("nextPage"))
    }

    @Test
    fun eachRefusalHasItsReason() = roomTest(DemoFriends.EACH_STATE) { room ->
        val model = room.visit()
        val reasons = mapOf(
            "lee@offline.example" to VisitRefusal.OFFLINE, "max@toolarge.example" to VisitRefusal.TOO_LARGE,
            "ivo@changing.example" to VisitRefusal.CHANGING, "uma@lockcheck.example" to VisitRefusal.LOCK_CHECK,
            "zoe@paused.example" to VisitRefusal.PAUSED, "sam@gone.example" to VisitRefusal.NOT_FRIENDS,
            "pia@old.example" to VisitRefusal.INCOMPATIBLE,
        )
        for ((address, reason) in reasons) {
            model.start(room.idOf(address))
            // Some books of a library that changes were there already.
            if (reason == VisitRefusal.CHANGING) {
                assertEquals(VisitPhase.Closing, model.state.value.phase)
                model.finishClosing()
            }
            assertEquals(VisitPhase.Refused(reason), model.state.value.phase, address)
            assertEquals(address, model.state.value.host?.address)
            assertNull(room.friendLibrary)
        }
        room.api.reject("firstPage", noConnection)
        model.start(room.idOf(KIM))
        assertEquals(VisitPhase.Refused(VisitRefusal.UNAVAILABLE), model.state.value.phase)
        model.tryAgain()
        assertEquals(VisitPhase.Open, model.state.value.phase)
        // The card of the friend is current again.
        val sam = room.session.friends.state.value.friends!!.friends.single { it.address == "sam@gone.example" }
        assertEquals(FriendCondition.NOT_AVAILABLE, sam.condition)
        model.start("unknown")
        assertEquals(VisitPhase.Refused(VisitRefusal.NOT_FRIENDS), model.state.value.phase)
    }

    /** The door closes in the same way for each reason: the state and its time are equal until the end of the motion. */
    @Test
    fun closesInTheSameWayForEachReason() = roomTest { room ->
        room.others.addUser(KIM, "Kim")
        val id = room.befriend()
        val model = room.visit()
        for (code in listOf(ApiErrorCode.NOT_FRIENDS, ApiErrorCode.FRIEND_PAUSED, ApiErrorCode.FRIEND_INCOMPATIBLE, ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE)) {
            model.start(id)
            val books = room.friendLibrary
            val requests = room.api.count("getFriends")
            room.api.reject("firstPage", apiError(409, code))
            model.refresh()
            runCurrent()
            assertEquals(VisitPhase.Closing, model.state.value.phase)
            assertFalse(code.name in model.state.value.toString())
            assertSame(books, room.friendLibrary)
            advanceTimeBy(VisitStore.CLOSING_LIMIT - 1.seconds)
            assertEquals(VisitPhase.Closing to requests, model.state.value.phase to room.api.count("getFriends"))
            advanceTimeBy(1.seconds)
            runCurrent()
            assertTrue(model.state.value.phase is VisitPhase.Refused)
            assertNull(room.friendLibrary)
        }
    }

    @Test
    fun confirmsTheOpenRoomEachFiveMinutes() = roomTest { room ->
        room.others.addUser(KIM, "Kim")
        val model = room.visit()
        model.start(room.befriend())
        val library = room.friendLibrary
        advanceTimeBy(5.minutes)
        runCurrent()
        assertEquals(2, room.api.count("firstPage"))
        assertSame(library, room.friendLibrary)
        // The answer that is on its way is the answer for a second focus too.
        val gate = room.api.stop("firstPage")
        model.refresh()
        model.refresh()
        gate.complete(Unit)
        runCurrent()
        assertEquals(3, room.api.count("firstPage"))

        // One failure and a second try.
        room.api.reject("firstPage", noConnection)
        model.refresh()
        runCurrent()
        assertEquals(VisitPhase.Open, model.state.value.phase)
        advanceTimeBy(31.seconds)
        assertEquals(5, room.api.count("firstPage"))
        // Two failures end the visit.
        room.others.setOnline("b.example", isOnline = false)
        model.refresh()
        advanceTimeBy(31.seconds)
        assertEquals(VisitPhase.Closing, model.state.value.phase)
        model.finishClosing()
        assertEquals(VisitPhase.Refused(VisitRefusal.OFFLINE), model.state.value.phase)
    }

    /** The end of a friendship takes effect also when the server never answers. */
    @Test
    fun closesWithoutAnAnswerAfterSixMinutes() = roomTest { room ->
        room.others.addUser(KIM, "Kim")
        val model = room.visit()
        model.start(room.befriend())
        room.api.stop("firstPage")
        advanceTimeBy(6.minutes - 1.seconds)
        assertEquals(VisitPhase.Open, model.state.value.phase)
        advanceTimeBy(1.seconds)
        runCurrent()
        assertEquals(VisitPhase.Closing, model.state.value.phase)
    }

    /** The time of the request counts, not the time of the answer. */
    @Test
    fun aSlowAnswerDoesNotMoveTheEnd() = roomTest { room ->
        room.others.addUser(KIM, "Kim")
        val id = room.befriend()
        val model = room.visit()
        val gate = room.api.stop("firstPage")
        model.start(id)
        advanceTimeBy(2.minutes)
        gate.complete(Unit)
        runCurrent()
        assertEquals(VisitPhase.Open, model.state.value.phase)
        room.api.stop("firstPage")
        advanceTimeBy(4.minutes)
        runCurrent()
        assertEquals(VisitPhase.Closing, model.state.value.phase)
    }

    @Test
    fun aNewVersionComesInOneStep() = roomTest { room ->
        room.others.addUser(KIM, "Kim")
        val model = room.visit()
        model.start(room.befriend())
        val before = room.friendLibrary
        room.others.addUser(KIM, "Kim B.", largeRoom("Kim B.", 700))
        val gate = room.api.stop("nextPage")
        model.refresh()
        runCurrent()
        assertSame(before, room.friendLibrary)
        gate.complete(Unit)
        runCurrent()
        assertTrue(room.friendLibrary!!.items.size >= 700)
        assertEquals(room.friendLibrary!!.items.size, model.state.value.progress?.books)
    }

    /** The scene must drop the images of the friend. */
    @Test
    fun givesTheCoversOfAnEndedVisit() = roomTest { room ->
        room.server.otherInstances.addUser(KIM, "Kim", largeRoom("Kim", 30))
        val model = room.visit()
        model.start(room.befriend())
        val covers = room.friendLibrary!!.editions.mapNotNull { it.cover }.flatMap { listOf(it.coverUrl, it.smallUrl, it.mediumUrl) }.toSet()
        assertTrue(covers.isNotEmpty())
        assertEquals(emptySet(), model.state.value.endedCovers)
        model.leave()
        assertEquals(covers, model.state.value.endedCovers)
        model.forgetCovers()
        assertEquals(VisitState(), model.state.value)
    }

    @Test
    fun theEndOfTheSessionEndsTheVisit() = roomTest(DemoFriends.EACH_STATE) { room ->
        val model = room.visit()
        val copies = room.copies()
        model.start(room.idOf(KIM))
        copies.copy(room.friendLibrary!!.items.first().id)
        assertEquals(1, copies.state.value.copies.size)
        room.expire()
        assertEquals(VisitPhase.Home to null, model.state.value.run { phase to host })
        assertNull(room.friendLibrary)
        assertEquals(CopyState(), copies.state.value)
    }

    /** The room has no word and no gap for a hidden book, and no private note. */
    @Test
    fun aFriendsRoomTellsNothingAboutHiddenThings() = roomTest(DemoFriends.EACH_SWITCH) { room ->
        val model = room.visit()
        val bookcase = room.bookcase()
        for (friend in room.saved().friends.filter { it.address.startsWith("see-") }) {
            model.start(friend.id)
            val state = bookcase.state.value
            assertEquals("cart" in friend.address, state.hasCart, friend.address)
            assertEquals(5, state.shelves.single().books.size)
            assertEquals(if (state.hasCart) 2 else 0, state.cart.books.size)
            for (item in room.friendLibrary!!.items) {
                assertFalse(item.hidden)
                assertNull(item.privateNotes)
                assertEquals("ratings" in friend.address && item.reads.isNotEmpty(), item.reads.any { it.ratingQuarters != null })
                assertEquals("reviews" in friend.address && item.reads.isNotEmpty(), item.reads.any { it.review != null })
            }
        }
    }

    // The rooms of a friend.

    @Test
    fun goesFromOneRoomToAnother() = roomTest(DemoFriends.EACH_ROOM, openWings = Wing.entries.toSet()) { room ->
        val model = room.visit()
        val bookcase = room.bookcase()
        model.start(room.idOf("vera@rooms.example"), Wing.VIDEO)
        val films = model.state.value
        assertEquals(VisitPhase.Open to Wing.VIDEO, films.phase to films.wing)
        assertEquals(listOf(Wing.VIDEO, Wing.BOOKS, Wing.GAMES), films.wings)
        assertEquals(Wing.VIDEO, room.friendLibrary?.wing)
        val shown = bookcase.state.value.books().keys

        val gate = room.api.stop("firstPage")
        model.goTo(Wing.GAMES)
        // On the way, the room is empty, and the user can already choose another one.
        assertEquals(VisitPhase.Waiting to films.host, model.state.value.run { phase to host })
        assertEquals(films.wings to Wing.GAMES, model.state.value.run { wings to wing })
        assertNull(room.friendLibrary)
        gate.complete(Unit)
        runCurrent()
        assertEquals(VisitPhase.Open, model.state.value.phase)
        assertEquals(setOf(ItemKind.GAME), room.friendLibrary!!.items.map { it.kind }.toSet())
        assertTrue(bookcase.state.value.books().keys.none { it in shown })

        // The same room again asks nobody.
        val requests = room.api.count("firstPage")
        model.goTo(Wing.GAMES)
        assertEquals(requests, room.api.count("firstPage"))
        model.leave()
        model.goTo(Wing.BOOKS)
        assertEquals(VisitPhase.Home, model.state.value.phase)
    }

    /** The user sees one state for each reason, and it isn't a refusal: the friend is there. */
    @Test
    fun aRoomThatTheFriendDoesNotShowIsNotThere() = roomTest(DemoFriends.EACH_ROOM, openWings = Wing.entries.toSet()) { room ->
        val model = room.visit()
        val expected = mapOf("nina@a.example" to listOf(Wing.BOOKS, Wing.GAMES), "rike@a.example" to emptyList())
        for ((address, wings) in expected) {
            model.start(room.idOf(address), Wing.VIDEO)
            assertEquals(VisitPhase.Open to wings, model.state.value.run { phase to this.wings }, address)
            assertFalse(model.state.value.isRoomThere)
            assertEquals(0, room.friendLibrary!!.run { items.size + shelves.size })
        }
        model.start(room.idOf("otto@a.example"), Wing.VIDEO)
        assertTrue(model.state.value.isRoomThere)
    }

    /** The own instance has only the books, so the list has no other room. */
    @Test
    fun offersOnlyTheRoomsOfTheOwnInstance() = roomTest(DemoFriends.EACH_ROOM) { room ->
        val model = room.visit()
        model.start(room.idOf("vera@rooms.example"))
        assertEquals(listOf(Wing.BOOKS), model.state.value.wings)
        model.goTo(Wing.VIDEO)
        assertFalse(model.state.value.isRoomThere)
    }

    /** Films, series, and games have no copy yet. */
    @Test
    fun onlyABookHasACopy() = roomTest(DemoFriends.EACH_ROOM, openWings = Wing.entries.toSet()) { room ->
        val model = room.visit()
        val copies = room.copies()
        model.start(room.idOf("vera@rooms.example"), Wing.VIDEO)
        copies.copy(room.friendLibrary!!.items.first().id)
        assertEquals(CopyState(), copies.state.value)
    }

    @Test
    fun theRoomOfAFriendOnlyLendsABookToTheHand() = roomTest(DemoFriends.EACH_STATE) { room ->
        room.visit().start(room.idOf(KIM))
        val bookcase = room.bookcase()
        val before = bookcase.state.value
        val itemId = before.books().keys.first()
        bookcase.pickUp(itemId)
        val held = assertNotNull(bookcase.state.value.held)
        assertEquals(itemId, held.face.itemId)
        assertEquals(held.origin, held.target)
        // The place in the row stays.
        assertEquals(before.shelves, bookcase.state.value.shelves)
        bookcase.putBack()
        assertEquals(before, bookcase.state.value)
        assertEquals(0, room.api.calls.count { it in setOf("moveItem", "addItem", "removeItem", "setStatus") })
    }

}
