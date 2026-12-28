package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.noConnection
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class OpenInvitesViewModelTest {
    private fun OpenInvitesViewModel.ids() = state.value.slips.orEmpty().map { it.id }

    @Test
    fun aSlipHasTheMakerAndTheEndButNoCode() = keeperTest { room ->
        val invite = room.server.auth.createInvite()
        val slip = room.invites().state.value.slips.orEmpty().single()
        assertEquals("ann" to invite.expiresAt, slip.createdBy to slip.expiresAt)
        assertEquals(false, invite.code in slip.toString())
    }

    @Test
    fun oneMotionCancelsNothingAndTwoCancelOneTime() = keeperTest { room ->
        repeat(2) { room.server.auth.createInvite() }
        val model = room.invites()
        val (first, second) = model.ids()
        model.offerCancel(first)
        assertEquals(first, model.state.value.step.offered)
        model.goBack()
        model.confirm()
        assertEquals(0, room.api.count("cancelInvite"))

        val gate = room.api.stop("cancelInvite")
        model.offerCancel(first)
        repeat(2) { model.confirm() }
        // No guess: the slip stays until the answer comes.
        assertEquals(first to listOf(first, second), model.state.value.step.running to model.ids())
        gate.complete(Unit)
        assertEquals(1, room.api.count("cancelInvite"))
        assertEquals(listOf(second), model.ids())
        assertEquals(StepState(), model.state.value.step)
    }

    @Test
    fun anInviteThatSomebodyUsedCannotBeOffered() = keeperTest { room ->
        room.server.auth.createInvite()
        val model = room.invites()
        val id = model.ids().single()
        room.server.accounts.cancelInvite(id)
        model.offerCancel(id)
        // The second motion finds no invite, and the slip goes.
        model.confirm()
        assertEquals(id to ProblemKind.NOT_FOUND, model.state.value.step.run { failed to problem?.kind })
        assertEquals(emptyList(), model.ids())
        model.goBack()
        model.offerCancel(id)
        assertNull(model.state.value.step.offered)
    }

    @Test
    fun aNewInviteOfThisReaderIsThereWhenTheLedgerOpensAgain() = keeperTest { room ->
        val model = room.invites()
        assertEquals(emptyList(), model.state.value.slips)
        room.session.createInvite()
        // The ledger doesn't open with the old list.
        assertNull(model.state.value.slips)
        model.refresh()
        assertEquals(1, model.ids().size)
    }

    @Test
    fun aLostAnswerShowsTheStateOfTheServer() = keeperTest { room ->
        room.server.auth.createInvite()
        val model = room.invites()
        room.api.lose("cancelInvite", noConnection)
        model.offerCancel(model.ids().single())
        model.confirm()
        assertEquals(ProblemKind.UNCONFIRMED, model.state.value.step.problem?.kind)
        assertEquals(emptyList(), model.ids())
    }

    @Test
    fun aReaderWithoutTheRoleGetsNoSlipsAndSendsNoCall() = keeperTest { room ->
        room.server.auth.createInvite()
        val model = room.invites()
        model.offerCancel(model.ids().single())
        room.signIn("bob")
        val calls = room.api.count("getOpenInvites")
        assertEquals(OpenInvitesState(), model.state.value)
        model.refresh()
        model.confirm()
        assertEquals(calls to 0, room.api.count("getOpenInvites") to room.api.count("cancelInvite"))
    }
}
