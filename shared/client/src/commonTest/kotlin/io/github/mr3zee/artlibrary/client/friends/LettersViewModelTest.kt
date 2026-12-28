package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.auth.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.memory.DemoFriends
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.domain.validateLetterIds
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

@OptIn(ExperimentalCoroutinesApi::class)
class LettersViewModelTest {
    private inline fun <reified T : MailLetter> LettersViewModel.find(address: String = ""): T =
        state.value.letters.filterIsInstance<T>().first { address in it.toString() }

    @Test
    fun hasALetterOfEachKind() = roomTest(DemoFriends.EACH_STATE) { room ->
        val model = room.letters()
        val letters = model.state.value.letters
        assertEquals(
            setOf("Request", "InviteUsed", "NewLock", "InviteNotValid", "FriendsExist", "PasswordLinkUsed", "InstanceKey"),
            letters.map { it::class.simpleName }.toSet(),
        )
        assertEquals(letters.size, letters.map { it.id }.distinct().size)
        assertEquals(listOf("finn@cross.example"), letters.filterIsInstance<MailLetter.Request>().filter { it.hasUnconfirmedInvite }.map { it.address })
        assertEquals(listOf("asta@again.example"), letters.filterIsInstance<MailLetter.Request>().filter { it.isFriendAlready }.map { it.address })
        assertNotNull(model.find<MailLetter.Request>("gus@").newLock)
        assertEquals("eve@b.example", model.find<MailLetter.InviteNotValid>().address)
        assertEquals(false, letters.any { it.canPutAway && (it is MailLetter.Request || it is MailLetter.NewLock || it is MailLetter.InstanceKey) })
    }

    @Test
    fun eachLetterGoesAway() = roomTest(DemoFriends.EACH_STATE) { room ->
        val model = room.letters()
        repeat(4) { model.putAway(model.state.value.letters.first { it.canPutAway }.id) }
        assertEquals(setOf("Request", "NewLock", "InstanceKey"), model.state.value.letters.map { it::class.simpleName }.toSet())

        model.accept(model.find<MailLetter.Request>("oskar").id)
        model.decline(model.find<MailLetter.Request>("asta").id)
        model.blockSender(model.find<MailLetter.Request>("finn").id, wholeDomain = true)
        assertTrue(room.saved().blocks.any { it.target == BlockTarget.Domain("cross.example") })
        val gus = model.find<MailLetter.Request>("gus")
        model.accept(gus.id, "a key that the user saw before")
        assertEquals(ClientMessages.friendsLockChanged(), model.state.value.problem?.message)
        model.accept(gus.id, gus.newLock?.offeredKeyId)
        val lock = model.find<MailLetter.NewLock>("noor")
        model.putAway(lock.id)
        assertEquals(lock, model.find<MailLetter.NewLock>("noor"))
        model.confirmLock(lock.id, lock.lock.offeredKeyId)
        assertEquals(listOf("InstanceKey"), model.state.value.letters.map { it::class.simpleName })
        // The next request brings nothing back.
        advanceTimeBy(6.minutes)
        assertEquals(listOf("InstanceKey"), model.state.value.letters.map { it::class.simpleName })
    }

    @Test
    fun endsTheContactFromALetter() = roomTest(DemoFriends.EACH_STATE) { room ->
        val model = room.letters()
        model.endContact(model.find<MailLetter.NewLock>("noor").id)
        model.endContact(model.find<MailLetter.InviteUsed>("liv").id)
        assertTrue(room.saved().friends.none { it.address.startsWith("noor") || it.address.startsWith("liv") })
        assertTrue(model.state.value.letters.none { it is MailLetter.NewLock || it is MailLetter.InviteUsed })
    }

    /** No letter tells the end of a friendship or a decline. */
    @Test
    fun theEndOfAFriendshipIsNoLetter() = roomTest { room ->
        room.others.addUser(KIM, "Kim")
        val model = room.letters()
        room.befriend()
        val before = model.state.value.letters
        room.others.end(KIM, ME)
        model.refresh()
        advanceTimeBy(10.minutes)
        assertEquals(before, model.state.value.letters)
    }

    @Test
    fun aLetterStaysReadUntilItsLockChangesAgain() = roomTest(DemoFriends.EACH_STATE) { room ->
        val model = room.letters()
        val lock = model.find<MailLetter.NewLock>("noor")
        model.read(lock.id)
        model.read("unknown")
        assertEquals(setOf(lock.id), model.state.value.readIds)
        room.others.changeLock("newlock.example")
        advanceTimeBy(5.minutes)
        runCurrent()
        assertNotEquals(lock.id, model.find<MailLetter.NewLock>("noor").id)
        assertEquals(emptySet(), model.state.value.readIds)
    }

    /** P-263. */
    @Test
    fun anotherDeviceShowsAnOpenedLetterAsOpened() = roomTest(DemoFriends.EACH_STATE) { room ->
        val model = room.letters()
        val (first, second) = model.state.value.letters.map { it.id }
        model.read(first)
        assertEquals(listOf(first), room.server.auth.openedLetters().ids)
        val other = room.letters()
        assertEquals(setOf(first), other.state.value.readIds)
        assertTrue(other.state.value.isComplete)

        other.read(second)
        other.read(second)
        assertEquals(2, room.api.count("changeOpenedLetters"))
        assertEquals(setOf(first), model.state.value.readIds)
        advanceTimeBy(5.minutes)
        runCurrent()
        assertEquals(setOf(first, second), model.state.value.readIds)
    }

    /** Otherwise an opened letter stands forward first, and then it goes back. */
    @Test
    fun theListOfOpenedLettersComesBeforeTheLetters() = roomTest(DemoFriends.EACH_STATE) { room ->
        val opened = room.saved().letters.first().id
        room.server.auth.changeOpenedLetters(ChangeOpenedLettersRequest(listOf(opened)))
        val gate = room.api.stop("openedLetters")
        val model = room.letters()
        // The address book loads the same friends.
        room.friends()
        runCurrent()
        assertEquals(emptyList(), model.state.value.letters)
        assertEquals(false, model.state.value.isComplete)
        gate.complete(Unit)
        runCurrent()
        assertTrue(model.state.value.isComplete)
        assertEquals(setOf(opened), model.state.value.readIds)
    }

    @Test
    fun aFailureOfTheListIsNoProblemOfTheReader() = roomTest(DemoFriends.EACH_STATE) { room ->
        room.api.reject("openedLetters", noConnection)
        val model = room.letters()
        assertTrue(model.state.value.isComplete && model.state.value.letters.isNotEmpty())
        val letter = model.state.value.letters.first().id

        room.api.reject("changeOpenedLetters", noConnection)
        model.read(letter)
        assertEquals(setOf(letter), model.state.value.readIds)
        assertEquals(null, model.state.value.problem)
        assertEquals(emptyList(), room.server.auth.openedLetters().ids)
        // The next question sends it again.
        advanceTimeBy(5.minutes)
        runCurrent()
        assertEquals(listOf(letter), room.server.auth.openedLetters().ids)
        assertEquals(setOf(letter), model.state.value.readIds)
    }

    @Test
    fun theServerForgetsOnlyLettersThatAreGone() = roomTest(DemoFriends.EACH_STATE) { room ->
        val model = room.letters()
        val request = model.find<MailLetter.Request>("oskar").id
        val lock = model.find<MailLetter.NewLock>("noor").id
        for (id in listOf(request, lock)) model.read(id)
        model.decline(request)

        // One source fails, so the app doesn't know if a letter is gone.
        for (call in listOf("getFriends", "getSharing", "getSettings")) {
            room.api.reject(call, noConnection)
            advanceTimeBy(5.minutes)
            runCurrent()
            assertEquals(setOf(request, lock), room.server.auth.openedLetters().ids.toSet(), call)
        }
        advanceTimeBy(5.minutes)
        runCurrent()
        assertEquals(listOf(lock), room.server.auth.openedLetters().ids)
        assertEquals(setOf(lock), model.state.value.readIds)
    }

    @Test
    fun theNextReaderHasTheirOwnList() = roomTest(DemoFriends.EACH_STATE) { room ->
        val model = room.letters()
        val letter = model.state.value.letters.first().id
        model.read(letter)
        room.expire()
        room.registerOther()
        assertEquals(emptyList(), room.server.auth.openedLetters().ids)
        room.expire()
        room.signInAs()
        assertEquals(setOf(letter), model.state.value.readIds)
    }

    /** The server refuses another form of an ID, and then no device ever knows that the letter is opened. */
    @Test
    fun theServerAcceptsTheIdOfEachLetter() = roomTest(DemoFriends.EACH_STATE) { room ->
        val model = room.letters()
        val ids = model.state.value.letters.map { it.id }
        assertEquals(ids, validateLetterIds(ids).valueOrNull())
        for (id in ids) model.read(id)
        assertEquals(ids.toSet(), room.server.auth.openedLetters().ids.toSet())
    }

    @Test
    fun asksAtEachIntervalWhileThePageIsVisible() = roomTest { room ->
        val model = room.letters()
        assertEquals(1, room.api.count("getFriends"))
        room.others.addUser(KIM, "Kim")
        room.others.sendRequest(KIM, ME)
        advanceTimeBy(299.seconds)
        assertEquals(1, room.api.count("getFriends"))
        advanceTimeBy(2.seconds)
        assertEquals(2, room.api.count("getFriends"))
        assertIs<MailLetter.Request>(model.find<MailLetter.Request>(KIM))

        model.setPageVisible(false)
        advanceTimeBy(60.minutes)
        model.refresh()
        advanceTimeBy(60.minutes)
        assertEquals(2, room.api.count("getFriends"))
        model.setPageVisible(true)
        runCurrent()
        assertEquals(3, room.api.count("getFriends"))
        advanceTimeBy(5.minutes)
        runCurrent()
        assertEquals(4, room.api.count("getFriends"))
    }

    /** Somebody uses a password link while the app is open. */
    @Test
    fun theLetterAboutAPasswordLinkArrives() = roomTest { room ->
        val model = room.letters()
        val account = room.server.state.accounts.getValue(ME)
        account.account = account.account.copy(passwordLinkUsedAt = room.clock.now())
        advanceTimeBy(5.minutes + 1.seconds)
        model.putAway(model.find<MailLetter.PasswordLinkUsed>().id)
        assertTrue(model.state.value.letters.none { it is MailLetter.PasswordLinkUsed })
    }

    /** The window can get the focus many times in a second. */
    @Test
    fun manyFocusesMakeOneRequest() = roomTest { room ->
        val model = room.letters()
        repeat(20) {
            model.refresh()
            advanceTimeBy(1.seconds)
        }
        assertEquals(2, room.api.count("getFriends"))
    }

    /** The letters come in one answer for the friends, one for the sharing, and one for the instance. The room announces only a letter that comes later. */
    @Test
    fun isCompleteWhenAllWaitingLettersAreThere() = roomTest(DemoFriends.EACH_STATE) { room ->
        val gates = listOf("getSharing", "getSettings").map(room.api::stop)
        val model = room.letters()
        assertTrue(model.state.value.letters.any { it is MailLetter.Request })
        for (gate in gates) {
            assertEquals(false, model.state.value.isComplete)
            gate.complete(Unit)
            runCurrent()
        }
        assertTrue(model.state.value.isComplete)
        val waiting = model.state.value.letters
        assertTrue(waiting.any { it is MailLetter.FriendsExist } && waiting.any { it is MailLetter.InstanceKey })

        room.expire()
        assertEquals(false, model.state.value.isComplete)
        room.signInAs()
        assertTrue(model.state.value.isComplete)
        assertEquals(waiting.map { it.id }.toSet(), model.state.value.letters.map { it.id }.toSet())
    }

    @Test
    fun asksNothingWithoutASession() = roomTest(DemoFriends.EACH_STATE) { room ->
        val model = room.letters()
        room.expire()
        assertEquals(LettersState(), model.state.value)
        val calls = room.api.calls.size
        advanceTimeBy(60.minutes)
        assertEquals(calls, room.api.calls.size)
        // A member gets no letter about the instance, and none of the last reader.
        room.registerOther()
        assertEquals(emptyList(), model.state.value.letters)
        assertEquals(1, room.api.count("getSettings"))
    }
}
