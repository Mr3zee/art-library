package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.federation.ProxyState
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.noConnection
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class NewReadersViewModelTest {
    private suspend fun KeeperRoom.modeOfServer() = server.auth.instance().registrationMode

    @Test
    fun theSignNeedsTwoMotions() = keeperTest { room ->
        val model = room.sign()
        assertEquals(RegistrationMode.OPEN, model.state.value.mode)
        // The sign has this face already.
        model.offer(RegistrationMode.OPEN)
        assertNull(model.state.value.step.offered)
        model.offer(RegistrationMode.CLOSED)
        assertEquals(RegistrationMode.CLOSED, model.state.value.step.offered)
        model.goBack()
        model.confirm()
        assertEquals(0, room.api.count("setRegistrationMode"))

        val gate = room.api.stop("setRegistrationMode")
        model.offer(RegistrationMode.CLOSED)
        model.confirm()
        model.confirm()
        assertEquals(RegistrationMode.CLOSED to RegistrationMode.OPEN, model.state.value.step.running to model.state.value.mode)
        gate.complete(Unit)
        assertEquals(1, room.api.count("setRegistrationMode"))
        assertEquals(RegistrationMode.CLOSED, model.state.value.mode)
        assertEquals(RegistrationMode.CLOSED, room.modeOfServer())
    }

    @Test
    fun turnsToEachFace() = keeperTest { room ->
        val model = room.sign()
        for (mode in listOf(RegistrationMode.INVITE, RegistrationMode.CLOSED, RegistrationMode.OPEN)) {
            model.offer(mode)
            assertEquals(20, model.state.value.accountsEachDay)
            model.confirm()
            assertEquals(mode, model.state.value.mode)
            // The reader's card shows the same mode after a sign-out, without a reload of the page.
            assertEquals(mode, room.session.state.value.instance?.registrationMode)
        }
    }

    @Test
    fun aFailureShowsTheModeOfTheServer() = keeperTest { room ->
        val model = room.sign()
        room.api.lose("setRegistrationMode", noConnection)
        model.offer(RegistrationMode.INVITE)
        model.confirm()
        assertEquals(ProblemKind.UNCONFIRMED, model.state.value.step.problem?.kind)
        assertEquals(RegistrationMode.INVITE, model.state.value.mode)
        room.api.reject("setRegistrationMode", apiError(429, ApiErrorCode.TOO_MANY_REQUESTS))
        model.offer(RegistrationMode.OPEN)
        model.confirm()
        assertEquals(RegistrationMode.OPEN to ProblemKind.TOO_MANY_REQUESTS, model.state.value.step.run { failed to problem?.kind })
        assertEquals(RegistrationMode.INVITE, model.state.value.mode)
    }

    @Test
    fun showsTheCardOfTheLibrary() = keeperTest { room ->
        room.changeSettings = { it.copy(proxy = ProxyState.NOT_TRUSTED) }
        assertEquals(LibraryCard("Demo library", "a.example", "ann@a.example", "a.example:443", 1, ProxyState.NOT_TRUSTED), room.sign().state.value.card)
    }

    @Test
    fun theSignWorksWithoutTheContactService() = keeperTest { room ->
        room.api.reject("getSettings", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        val model = room.sign()
        assertEquals(LibraryCard("Demo library"), assertNotNull(model.state.value.card))
        model.offer(RegistrationMode.CLOSED)
        model.confirm()
        assertEquals(RegistrationMode.CLOSED, room.modeOfServer())
    }
}
