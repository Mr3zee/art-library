package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.InviteState
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.library.OpenBookViewModel
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.FriendLimits
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.seconds

@OptIn(ExperimentalCoroutinesApi::class)
class InvitesViewModelTest {
    @Test
    fun makesListsAndRevokesALink() = runTest {
        val room = FriendsRoom(this)
        val model = room.invites()
        model.create()
        val link = assertNotNull(model.state.value.newLink)
        assertEquals(listOf(link.id), model.state.value.links.map { it.id })
        assertFalse(link.link in model.state.value.toString())
        model.putAwayNewLink()
        assertNull(model.state.value.newLink)
        assertEquals(1, model.state.value.links.size)

        room.others.addUser(KIM, "Kim")
        room.others.sendRequest(KIM, ME, link.link)
        // The app doesn't know yet that a person used it.
        model.revoke(link.id)
        assertNull(model.state.value.problem)
        assertEquals(listOf(InviteState.USED), model.state.value.links.map { it.state })

        model.create()
        model.revoke(model.state.value.newLink!!.id)
        assertNull(model.state.value.newLink)
        assertEquals(1, model.state.value.links.size)
    }

    @Test
    fun aLinkLeavesWhenItExpires() = runTest {
        val model = FriendsRoom(this).invites()
        model.create()
        advanceTimeBy(3.days)
        model.putAwayNewLink()
        model.create()
        advanceTimeBy(FriendLimits.INVITE_LIFETIME - 3.days)
        runCurrent()
        assertEquals(listOf(model.state.value.newLink?.id), model.state.value.links.map { it.id })
        advanceTimeBy(3.days)
        runCurrent()
        assertEquals(0 to null, model.state.value.run { links.size to newLink })
    }

    @Test
    fun hasALimit() = runTest {
        val room = FriendsRoom(this)
        val model = room.invites()
        repeat(FriendLimits.MAX_OPEN_INVITES) { model.create() }
        assertEquals(Messages.INVITE_LIMIT, model.state.value.limitReason)
        model.create()
        assertEquals(FriendLimits.MAX_OPEN_INVITES, room.api.count("createFriendInvite"))
    }

    @Test
    fun keepsANewLinkWhenTheListDoesNotLoad() = runTest {
        val room = FriendsRoom(this)
        val model = room.invites()
        room.api.reject("getFriends", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        model.create()
        assertNotNull(model.state.value.newLink)
        assertFalse(model.state.value.isCreating)
        room.expire()
        assertEquals(InvitesState(), model.state.value)
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class SharingViewModelTest {
    @Test
    fun sendsAllSwitchesAndEndsTheReview() = runTest {
        val room = FriendsRoom(this)
        val model = room.sharing()
        assertTrue(model.state.value.mustReview)
        model.confirm()
        assertFalse(model.state.value.mustReview)
        model.showRatings(false)
        model.showDates(false)
        model.showReviews(true)
        model.showWishlist(false)
        val expected = SharingSwitches(showRatings = false, showDates = false, showReviews = true, showWishlist = false)
        assertEquals(expected, model.state.value.switches)
        assertEquals(expected, room.server.sharing.getSharing().switches)
    }

    @Test
    fun fastTogglesSendTheLastState() = runTest {
        val room = FriendsRoom(this)
        val model = room.sharing()
        val gate = room.api.stop("setSwitches")
        model.showRatings(false)
        model.showDates(false)
        model.showWishlist(false)
        assertEquals(false to true, model.state.value.run { switches!!.showWishlist to isSaving })
        gate.complete(Unit)
        runCurrent()
        assertEquals(2, room.api.count("setSwitches"))
        assertEquals(SharingSwitches(false, false, model.state.value.switches!!.showReviews, false), room.server.sharing.getSharing().switches)
        assertFalse(model.state.value.isSaving)
    }

    /** A switch that looks off while friends still see the data is a leak. */
    @Test
    fun aFailureShowsTheSwitchesOfTheServer() = runTest {
        val room = FriendsRoom(this)
        val model = room.sharing()
        val before = model.state.value.switches
        room.api.reject("setSwitches", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        model.showRatings(!before!!.showRatings)
        assertEquals(before, model.state.value.switches)
        assertNotNull(model.state.value.problem)
        room.expire()
        assertEquals(SharingState(), model.state.value)
    }

    @Test
    fun hidesABookAndShowsItAgain() = runTest {
        val room = FriendsRoom(this)
        val sharing = room.sharing()
        val session = room.session
        val open = OpenBookViewModel(session.library, session.undo, session.drafts, DateOrder.DAY_FIRST, session.api.sharing, room.dispatcher)
        open.subscribe {}
        val library = room.server.library.getLibrary()
        for (id in listOf(library.items.first().id, library.cart.first())) {
            open.pullOut(id)
            assertEquals(false, open.state.value.book?.isHidden)
            open.setHidden(true)
            assertEquals(true, open.state.value.book?.isHidden)
            assertEquals(listOf(id), sharing.state.value.hiddenBooks.map { it.itemId })
            assertTrue(room.server.library.getLibrary().items.single { it.id == id }.hidden)
            open.setHidden(true)
            open.setHidden(false)
            assertEquals(emptyList(), sharing.state.value.hiddenBooks)
        }
        assertEquals(4, room.api.count("setHidden"))
        // The book shows it before the answer, and after a failure it is as before.
        val gate = room.api.stop("setHidden")
        open.setHidden(true)
        assertEquals(true, open.state.value.book?.isHidden)
        gate.complete(Unit)
        runCurrent()
        open.setHidden(false)
        room.api.reject("setHidden", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        open.setHidden(true)
        assertEquals(false, open.state.value.book?.isHidden)
        advanceTimeBy(1.seconds)
    }

    /** The list on the card of the address book shows a book again without opening it. */
    @Test
    fun theListOfHiddenBooksShowsABookAgain() = runTest {
        val room = FriendsRoom(this)
        val model = room.sharing()
        val library = room.server.library.getLibrary()
        val item = library.items.first()
        model.setHidden(item.id, true)
        val title = library.editions.single { it.id == item.recordId }.title
        assertEquals(listOf(item.id to title), model.state.value.hiddenBooks.map { it.itemId to it.title })
        // A book that looks shown while the server still hides it is wrong, and so is the other way.
        room.api.reject("setHidden", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        model.setHidden(item.id, false)
        assertEquals(1, model.state.value.hiddenBooks.size)
        assertNotNull(model.state.value.problem)
        model.setHidden(item.id, false)
        assertEquals(emptyList(), model.state.value.hiddenBooks)
        assertEquals(null, model.state.value.problem)
        assertFalse(room.server.library.getLibrary().items.single { it.id == item.id }.hidden)
    }
}
