package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.InviteState
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.WingSharing
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.library.OpenBookViewModel
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest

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
        model.showProgress(false)
        val expected = SharingSwitches(showRatings = false, showDates = false, showReviews = true, showWishlist = false, showProgress = false)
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
        assertEquals(model.state.value.switches!!.copy(showRatings = false, showDates = false, showWishlist = false), room.server.sharing.getSharing().switches)
        assertFalse(model.state.value.isSaving)
    }

    /** One line for each open room. The user can close a room before the review of the switches ends. */
    @Test
    fun opensAndClosesTheRoomsForFriends() = runTest {
        val room = FriendsRoom(this, openWings = setOf(Wing.BOOKS, Wing.GAMES))
        val model = room.sharing()
        assertEquals(listOf(WingSharing(Wing.BOOKS, true), WingSharing(Wing.GAMES, true)), model.state.value.wings)
        model.shareWing(Wing.GAMES, false)
        assertEquals(listOf(WingSharing(Wing.BOOKS, true), WingSharing(Wing.GAMES, false)), model.state.value.wings)
        assertEquals(model.state.value.wings, room.server.sharing.getSharing().wings)
        assertTrue(model.state.value.mustReview)
        // Nothing to change, and a room that isn't open.
        model.shareWing(Wing.GAMES, false)
        model.shareWing(Wing.VIDEO, false)
        assertEquals(1, room.api.count("setWingShared"))
        model.shareWing(Wing.GAMES, true)
        assertEquals(true, room.server.sharing.getSharing().wings.last().isShared)
    }

    @Test
    fun fastTogglesOfRoomsAndSwitchesSendTheLastState() = runTest {
        val room = FriendsRoom(this, openWings = setOf(Wing.BOOKS, Wing.GAMES))
        val model = room.sharing()
        val gate = room.api.stop("setWingShared")
        model.shareWing(Wing.BOOKS, false)
        model.shareWing(Wing.GAMES, false)
        model.shareWing(Wing.BOOKS, true)
        model.showRatings(false)
        val expected = listOf(WingSharing(Wing.BOOKS, true), WingSharing(Wing.GAMES, false))
        assertEquals(expected to true, model.state.value.run { wings to isSaving })
        gate.complete(Unit)
        runCurrent()
        val stored = room.server.sharing.getSharing()
        assertEquals(expected to false, stored.wings to stored.switches.showRatings)
        assertEquals(expected to false, model.state.value.run { wings to isSaving })
    }

    /** A room that looks closed while friends still see it is a leak. */
    @Test
    fun aFailureShowsTheRoomsOfTheServer() = runTest {
        val room = FriendsRoom(this)
        val model = room.sharing()
        room.api.reject("setWingShared", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        model.shareWing(Wing.BOOKS, false)
        assertEquals(listOf(WingSharing(Wing.BOOKS, true)), model.state.value.wings)
        assertNotNull(model.state.value.problem)
        assertFalse(model.state.value.isSaving)
    }

    /** The second try changes only its own switch: another device can change the other ones before it. */
    @Test
    fun theSecondTryKeepsTheChangesOfAnotherDevice() = runTest {
        val room = FriendsRoom(this)
        val model = room.sharing()
        val before = model.state.value.switches!!
        room.api.reject("setSwitches", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        model.showProgress(false)
        assertTrue(model.state.value.canTryAgain)
        room.server.sharing.setSwitches(before.copy(showDates = false))
        // The room learns it, and the failure stays visible.
        room.session.sharing.refresh()
        assertTrue(model.state.value.canTryAgain)
        model.tryAgain()
        val expected = before.copy(showDates = false, showProgress = false)
        assertEquals(expected, room.server.sharing.getSharing().switches)
        assertEquals(Triple(expected, null, false), model.state.value.run { Triple(switches, problem, canTryAgain) })
    }

    @Test
    fun aFailedRoomClosesWithTheSecondTry() = runTest {
        val room = FriendsRoom(this)
        val model = room.sharing()
        room.api.reject("setWingShared", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        model.shareWing(Wing.BOOKS, false)
        model.tryAgain()
        assertEquals(listOf(WingSharing(Wing.BOOKS, false)), room.server.sharing.getSharing().wings)
        assertNull(model.state.value.problem)
        // Nothing to do again.
        model.tryAgain()
        assertEquals(2, room.api.count("setWingShared"))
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
        val open = OpenBookViewModel(session.library, session.drafts, DateOrder.DAY_FIRST, session.api.sharing, room.dispatcher)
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
