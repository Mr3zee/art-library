package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.friends.LettersViewModel
import io.github.mr3zee.artlibrary.client.friends.MailLetter
import io.github.mr3zee.artlibrary.client.noConnection
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Instant

class KeyCabinetViewModelTest {
    private val KeyCabinetViewModel.key get() = assertNotNull(state.value.key)

    private fun KeyCabinetViewModel.act(action: KeyAction) {
        offer(action)
        confirm()
    }

    @Test
    fun confirmsTheCopy() = keeperTest { room ->
        val model = room.cabinet()
        model.offer(KeyAction.CONFIRM_COPY)
        assertEquals(KeyStep(KeyAction.CONFIRM_COPY, model.key.id), model.state.value.step.offered)
        model.goBack()
        model.confirm()
        assertFalse(model.key.backupConfirmed)
        model.act(KeyAction.CONFIRM_COPY)
        assertTrue(model.key.backupConfirmed)
        // There is nothing to confirm any more.
        model.offer(KeyAction.CONFIRM_COPY)
        assertEquals(StepState(), model.state.value.step)
    }

    /** One store: the letter goes away with its cause, without another request. */
    @Test
    fun theLetterAboutTheKeyGoesAwayAtOnce() = keeperTest { room ->
        val letters = with(room) { LettersViewModel(session, clock = clock, dispatcher = testDispatcher).start() }
        val model = room.cabinet()
        assertTrue(letters.state.value.letters.any { it is MailLetter.InstanceKey })
        val loads = room.api.count("getSettings")
        model.act(KeyAction.CONFIRM_COPY)
        assertFalse(letters.state.value.letters.any { it is MailLetter.InstanceKey })
        assertEquals(loads, room.api.count("getSettings"))
    }

    @Test
    fun makesOneNewKey() = keeperTest { room ->
        val model = room.cabinet()
        model.act(KeyAction.CONFIRM_COPY)
        val old = model.key.id
        val gate = room.api.stop("rotateKey")
        model.act(KeyAction.REPLACE)
        model.act(KeyAction.REPLACE)
        assertEquals(old, model.key.id)
        gate.complete(Unit)
        assertEquals(1, room.api.count("rotateKey"))
        assertNotEquals(old, model.key.id)
        assertFalse(model.key.backupConfirmed)
    }

    /** Another tab made a new key after the first motion. The second motion must not be about a key that the reader never saw. */
    @Test
    fun aNewKeyFromAnotherTabTakesTheOfferBack() = keeperTest { room ->
        val model = room.cabinet()
        model.offer(KeyAction.REPLACE)
        room.server.federation.rotateKey(model.key.id)
        model.refresh()
        assertEquals(StepState(), model.state.value.step)

        model.offer(KeyAction.REPLACE)
        val newest = room.server.federation.rotateKey(model.key.id).key
        model.confirm()
        assertEquals(ApiErrorReason.KEY_CHANGED, model.state.value.step.problem?.reason)
        assertEquals(newest, model.key)
    }

    @Test
    fun eachRefusalHasItsReason() = keeperTest { room ->
        val model = room.cabinet()
        for (reason in ApiErrorReason.entries) {
            room.api.reject("rotateKey", GatewayException("no", 409, ApiError(ApiErrorCode.CONFLICT, "no", reason)))
            model.act(KeyAction.REPLACE)
            assertEquals(AdministrationProblem(ProblemKind.REJECTED, ApiErrorCode.CONFLICT, reason), model.state.value.step.problem)
        }
        // A reason of a newer server.
        room.api.reject("rotateKey", apiError(409, ApiErrorCode.CONFLICT))
        model.act(KeyAction.REPLACE)
        assertEquals(AdministrationProblem(ProblemKind.REJECTED, ApiErrorCode.CONFLICT), model.state.value.step.problem)
        room.server.federation.setMode(FederationMode.OFF)
        model.act(KeyAction.REPLACE)
        assertEquals(ApiErrorReason.MODE_OFF, model.state.value.step.problem?.reason)
    }

    @Test
    fun aNewKeyWithoutAnAnswerIsNotMadeAgain() = keeperTest { room ->
        val model = room.cabinet()
        val old = model.key.id
        room.api.lose("rotateKey", noConnection)
        model.act(KeyAction.REPLACE)
        assertEquals(1, room.api.count("rotateKey"))
        assertEquals(ProblemKind.UNCONFIRMED, model.state.value.step.problem?.kind)
        assertNotEquals(old, model.key.id)
    }

    @Test
    fun finishesARotationThatWaits() = keeperTest { room ->
        room.changeSettings = { it.copy(key = it.key?.copy(rotationWaits = true, nextKeyId = "next")) }
        val model = room.cabinet()
        model.offer(KeyAction.REPLACE)
        assertNull(model.state.value.step.offered)
        model.offer(KeyAction.FINISH_REPLACEMENT)
        assertEquals(KeyStep(KeyAction.FINISH_REPLACEMENT, "next"), model.state.value.step.offered)
        room.changeSettings = { it }
        model.confirm()
        assertEquals(1, room.api.count("finishKeyRotation"))
        assertFalse(model.key.rotationWaits)
        model.offer(KeyAction.FINISH_REPLACEMENT)
        assertNull(model.state.value.step.offered)
    }

    @Test
    fun showsARefusedKey() = keeperTest { room ->
        room.changeSettings = { it.copy(ownKeyRejectedSince = "2026-12-23") }
        assertTrue(room.cabinet().state.value.isRefused)
    }

    /** Two causes make one letter. Its time is the one of the later cause. */
    @Test
    fun theLetterAboutTheKeyHasTheTimeOfItsCause() = keeperTest { room ->
        fun letter(change: (FederationSettings) -> FederationSettings): MailLetter.InstanceKey {
            room.changeSettings = change
            val letters = with(room) { LettersViewModel(session, testDispatcher, clock).start() }
            return letters.state.value.letters.filterIsInstance<MailLetter.InstanceKey>().single()
        }
        val current = Instant.parse("2026-12-20T10:00:00Z")
        val rejected = Instant.parse("2026-12-23T00:00:00Z")
        fun FederationSettings.with(isSaved: Boolean, since: String?) =
            copy(key = key?.copy(backupConfirmed = isSaved, currentSince = current), ownKeyRejectedSince = since)
        assertEquals(MailLetter.InstanceKey(true, false, current), letter { it.with(isSaved = false, since = null) })
        assertEquals(MailLetter.InstanceKey(false, true, rejected), letter { it.with(isSaved = true, since = "2026-12-23") })
        assertEquals(MailLetter.InstanceKey(true, true, rejected), letter { it.with(isSaved = false, since = "2026-12-23") })
    }

    @Test
    fun withoutADomainThereIsNoKey() = keeperTest(domain = null) { room ->
        val model = room.cabinet()
        for (action in KeyAction.entries) model.act(action)
        assertEquals(KeyCabinetState(), model.state.value)
    }
}
