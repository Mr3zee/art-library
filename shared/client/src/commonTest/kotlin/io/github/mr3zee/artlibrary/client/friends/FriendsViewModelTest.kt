package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.client.memory.DemoFriends
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.domain.FriendLimits
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds

@OptIn(ExperimentalCoroutinesApi::class)
class FriendsViewModelTest {
    private fun FriendsViewModel.write(text: String) {
        typeRecipient(text)
        checkRecipient()
    }

    private fun FriendsViewModel.card(address: String) = state.value.cards.single { it.address == address }

    /** Sends a request, and returns each state of the draft with its time. */
    private fun TestScope.send(model: FriendsViewModel, text: String): List<Pair<Long, DraftPhase>> {
        model.clearDraft()
        model.write(text)
        val start = currentTime
        val seen = mutableListOf<Pair<Long, DraftPhase>>()
        val cards = model.state.value.cards.size
        model.sendRequest()
        seen += currentTime - start to model.state.value.draft.phase
        while (model.state.value.draft.phase == DraftPhase.SENDING) {
            assertEquals(cards, model.state.value.cards.size, "The card shows the time of the answer.")
            advanceTimeBy(1.milliseconds)
            runCurrent()
        }
        seen += currentTime - start to model.state.value.draft.phase
        return seen
    }

    @Test
    fun showsAllCardsInOneOrder() = runTest {
        val model = FriendsRoom(this, DemoFriends.EACH_STATE).friends()
        val state = model.state.value
        assertEquals("$ME@a.example", state.ownAddress)
        val names = state.cards.map { if (it is AddressCard.OfFriend) it.displayName else it.address }
        assertEquals(names.sortedBy { it.lowercase() }, names)
        assertEquals(14 + 4, state.cards.size)
        // It is a letter.
        assertTrue(state.cards.none { it.address == "eve@b.example" })
        assertEquals(CardCondition.NEW_LOCK, (model.card("noor@newlock.example") as AddressCard.OfFriend).condition)
        assertEquals(CardCondition.WAITING, (model.card("ron@waiting.example") as AddressCard.OfFriend).condition)
        assertEquals(4, state.received.size)
        assertEquals(2, state.blocks.size)
    }

    @Test
    fun aLargeBookHasEachFriend() = runTest {
        assertEquals(480, FriendsRoom(this, friendCount = 480).friends().state.value.cards.size)
    }

    /** P-046: a block, a decline, a missing user, an offline instance, and a slow answer look the same and take the same time. */
    @Test
    fun aSenderLearnsNothing() = runTest {
        val room = FriendsRoom(this, DemoFriends.EACH_STATE)
        room.others.addUser("tom@b.example", "Tom")
        val model = room.friends()
        // The demo has a request to Olga already.
        model.cancelRequest(model.card("olga@a.example").id)
        model.cancelRequest(model.card("nobody@b.example").id)
        val expected = listOf(0L to DraftPhase.SENDING, 1000L to DraftPhase.SENT)
        for (address in listOf("olga@a.example", "nobody@b.example", "nobody@a.example", "tom@b.example", "who@offline.example")) {
            assertEquals(expected, send(model, address), address)
            assertEquals(address, model.state.value.draft.recipient?.address)
            assertNull(model.state.value.problem)
        }
        val cards = listOf("olga@a.example", "nobody@b.example", "nobody@a.example", "tom@b.example").map { model.card(it) as AddressCard.Sent }
        assertEquals(1, cards.map { it.copy(id = "", address = "", sentAt = it.expiresAt, expiresAt = it.expiresAt) to (it.expiresAt - it.sentAt) }
            .map { it.first.newLock to it.second }.distinct().size)
        // A slow server doesn't end the motion earlier.
        val gate = room.api.stop("sendRequest")
        model.clearDraft()
        model.write("slow@b.example")
        model.sendRequest()
        advanceTimeBy(300.milliseconds)
        gate.complete(Unit)
        runCurrent()
        assertEquals(DraftPhase.SENDING, model.state.value.draft.phase)
        assertTrue(model.state.value.cards.none { it.address == "slow@b.example" })
        advanceTimeBy(701.milliseconds)
        assertEquals(DraftPhase.SENT, model.state.value.draft.phase)
    }

    /** P-046, P-059: after a decline, the card of the sender doesn't change. */
    @Test
    fun aDeclineIsInvisible() = runTest {
        val room = FriendsRoom(this)
        val model = room.friends()
        room.registerOther()
        room.signInAs()
        send(model, "other")
        val before = model.card("other@a.example")
        room.server.auth.login(LoginRequest("other", "long password"))
        room.server.friends.declineLetter(room.saved().letters.single().id)
        room.server.auth.login(LoginRequest(ME, InMemoryGateway.DEMO_PASSWORD))
        model.refresh()
        assertEquals(before, model.card("other@a.example"))
        assertEquals(Loading.Done, model.state.value.loading)
    }

    @Test
    fun checksTheTextWithoutTheServer() = runTest {
        val room = FriendsRoom(this)
        val model = room.friends()
        val calls = room.api.calls.size
        model.write("not an address")
        assertEquals(DraftPhase.WRITING, model.state.value.draft.phase)
        assertNotNull(model.state.value.draft.problem)
        model.write("$ME@a.example")
        assertEquals(ClientMessages.friendsOwnAddress(), model.state.value.draft.problem)
        model.write("kim")
        // The name of a user here gets the complete address.
        assertEquals(Recipient("kim@a.example"), model.state.value.draft.recipient)
        model.changeRecipient()
        assertEquals("kim" to DraftPhase.WRITING, model.state.value.draft.run { text to phase })
        assertEquals(calls, room.api.calls.size)
    }

    @Test
    fun withoutContactOnlyAReaderOfThisLibraryGetsARequest() = runTest {
        val room = FriendsRoom(this)
        val model = room.friends()
        room.server.turnContactOff()
        model.refresh()
        val calls = room.api.calls.size
        for (text in listOf(KIM, room.others.run { addUser(KIM, "Kim"); createInvite(KIM) })) {
            model.write(text)
            assertEquals(DraftPhase.WRITING to ClientMessages.friendsNoContact(), model.state.value.draft.run { phase to problem })
        }
        assertEquals(calls, room.api.calls.size)
        model.write("other@a.example")
        assertEquals("other@a.example", model.state.value.draft.recipient?.address)
    }

    /** The reader can close the book before the answer. The next opening says why the card wasn't sent. */
    @Test
    fun keepsTheReasonOfACardThatWasNotSent() = runTest {
        val room = FriendsRoom(this)
        val model = room.friends()
        room.api.reject("sendRequest", apiError(409, ApiErrorCode.ADDRESS_BLOCKED))
        send(model, KIM)
        model.refresh()
        assertEquals(ClientMessages.friendsBlocked(), model.state.value.problem?.message)
        model.clearDraft()
        assertNull(model.state.value.problem)
    }

    @Test
    fun usesAnInviteLinkAndHidesItsSecret() = runTest {
        val room = FriendsRoom(this)
        room.others.addUser(KIM, "Kim")
        val model = room.friends()
        val link = room.others.createInvite(KIM)
        model.write(link)
        val recipient = assertNotNull(model.state.value.draft.recipient)
        assertEquals(KIM to true, recipient.address to recipient.isInvite)
        assertFalse(link.substringAfter('#') in model.state.value.toString())
        model.sendRequest()
        advanceTimeBy(1001.milliseconds)
        assertEquals(CardCondition.OPEN, assertIs<AddressCard.OfFriend>(model.card(KIM)).condition)
        assertEquals("", model.state.value.draft.text)
        // The friend is there already, and this comes from the own side.
        send(model, KIM)
        assertEquals(ClientMessages.friendsAlready(), model.state.value.problem?.message)
        assertEquals(DraftPhase.CHECKING, model.state.value.draft.phase)
    }

    @Test
    fun showsAnErrorOfTheOwnSideAfterTheSameTime() = runTest {
        val room = FriendsRoom(this)
        val model = room.friends()
        val texts = mapOf(
            ApiErrorCode.INVALID_ADDRESS to ClientMessages.friendsWrongAddress(), ApiErrorCode.ADDRESS_BLOCKED to ClientMessages.friendsBlocked(),
            ApiErrorCode.FEDERATION_NOT_ALLOWED to ClientMessages.friendsNoContact(), ApiErrorCode.TOO_MANY_REQUESTS to ClientMessages.friendsRequestLimit(FriendLimits.MAX_REQUESTS_PER_DAY),
        )
        for ((code, text) in texts) {
            room.api.reject("sendRequest", apiError(409, code))
            assertEquals(listOf(0L to DraftPhase.SENDING, 1000L to DraftPhase.CHECKING), send(model, KIM))
            assertEquals(text, model.state.value.problem?.message)
        }
    }

    @Test
    fun findsARequestWhoseAnswerWasLost() = runTest {
        val room = FriendsRoom(this)
        val model = room.friends()
        room.api.lose("sendRequest")
        send(model, KIM)
        assertEquals(DraftPhase.SENT, model.state.value.draft.phase)
        room.api.reject("sendRequest", noConnection)
        send(model, "tom@b.example")
        assertEquals(DraftPhase.CHECKING to ProblemKind.UNCONFIRMED, model.state.value.run { draft.phase to problem?.kind })
    }

    @Test
    fun answersLettersAndChangesTheBook() = runTest {
        val room = FriendsRoom(this, DemoFriends.EACH_STATE)
        val model = room.friends()
        fun letter(address: String) = model.state.value.received.single { it.address == address }
        model.accept(letter("oskar@a.example").id)
        assertIs<AddressCard.OfFriend>(model.card("oskar@a.example"))
        // A new lock needs the key that the user saw.
        val gus = letter("gus@newkey.example")
        model.accept(gus.id)
        assertEquals(ClientMessages.friendsLockChanged(), model.state.value.problem?.message)
        model.accept(gus.id, gus.newLock?.offeredKeyId)
        assertIs<AddressCard.OfFriend>(model.card("gus@newkey.example"))
        assertNull(model.state.value.problem)
        model.decline(letter("finn@cross.example").id)
        assertTrue(model.state.value.received.none { it.address == "finn@cross.example" })

        val noor = model.card("noor@newlock.example")
        model.confirmNewLock(noor.id, noor.newLock!!.offeredKeyId)
        assertEquals(CardCondition.OPEN, (model.card("noor@newlock.example") as AddressCard.OfFriend).condition)
        model.removeFriend(model.card(KIM).id)
        model.blockAddress("mila@a.example")
        model.blockDomain("large.example")
        val left = model.state.value.cards.map { it.address }
        assertTrue(listOf(KIM, "mila@a.example", "bea@large.example").none { it in left })
        assertEquals(4, model.state.value.blocks.size)
        model.unblock(model.state.value.blocks.single { it.target == BlockTarget.Domain("large.example") }.id)
        assertEquals(3, model.state.value.blocks.size)
        // Another device removed it already.
        model.removeFriend("gone")
        assertNull(model.state.value.problem)
    }

    @Test
    fun forgetsEverythingAtTheEndOfTheSession() = runTest {
        val room = FriendsRoom(this, DemoFriends.EACH_STATE)
        val model = room.friends()
        model.write("secret@b.example")
        room.expire()
        assertEquals(FriendsState(), model.state.value)
        room.registerOther()
        assertEquals("other@a.example", model.state.value.ownAddress)
        assertEquals(emptyList(), model.state.value.cards)
        assertEquals(RequestDraft(), model.state.value.draft)
    }

    /** The answer for the last reader must not reach the next one. */
    @Test
    fun ignoresAnAnswerForTheLastReader() = runTest {
        val room = FriendsRoom(this, DemoFriends.EACH_STATE)
        val gate = room.api.stop("getFriends")
        val model = room.friends()
        room.session.signOut()
        room.session.register(RegisterRequest("other", "long password", "Other"))
        gate.complete(Unit)
        runCurrent()
        assertEquals("other@a.example" to 0, model.state.value.run { ownAddress to cards.size })
    }
}
