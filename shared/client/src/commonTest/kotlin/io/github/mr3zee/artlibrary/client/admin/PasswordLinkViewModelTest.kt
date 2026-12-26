package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.noConnection
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.hours

class PasswordLinkViewModelTest {
    private fun PasswordLinkViewModel.write(id: String): WrittenLink {
        offerLink(id)
        confirm()
        return assertNotNull(state.value.sheet)
    }

    @Test
    fun theLinkNeedsTwoMotions() = keeperTest { room ->
        val readers = room.readers()
        val model = room.links()
        model.offerLink(room.id("bob"))
        assertEquals(PasswordLinkState(StepState(offered = LinkStep(room.id("bob"), LinkAction.WRITE))), model.state.value)
        assertNull(room.openLink("bob"))
        model.goBack()
        model.confirm()
        assertNull(room.openLink("bob"))

        val gate = room.api.stop("createPasswordLink")
        model.offerLink(room.id("bob"))
        model.confirm()
        model.confirm()
        assertNull(model.state.value.sheet)
        gate.complete(Unit)
        val sheet = assertNotNull(model.state.value.sheet)
        assertEquals(1, room.api.count("createPasswordLink"))
        assertTrue(sheet.link.endsWith(assertNotNull(room.openLink("bob"))))
        assertEquals(room.clock.now() + 1.hours, sheet.expiresAt)
        // The envelope sticks out behind the strip at once.
        assertEquals(sheet.expiresAt, readers.strip("bob").linkExpiresAt)
    }

    @Test
    fun aNewLinkReplacesTheOpenOne() = keeperTest { room ->
        val model = room.links()
        val first = model.write(room.id("bob"))
        model.markCopied()
        model.closeSheet()
        model.offerLink(room.id("bob"))
        assertTrue(model.state.value.replacesLink)
        model.confirm()
        assertFalse(model.state.value.replacesLink)
        assertTrue(first.link != model.state.value.sheet?.link)
    }

    @Test
    fun aCopiedSheetClosesAtOnce() = keeperTest { room ->
        val model = room.links()
        model.write(room.id("bob"))
        model.markCopied()
        model.closeSheet()
        assertEquals(PasswordLinkState(), model.state.value)
    }

    /** Nobody can read the link again, so the first call only says it. */
    @Test
    fun aSheetWithoutACopyNeedsTwoCallsToClose() = keeperTest { room ->
        val model = room.links()
        val sheet = model.write(room.id("bob"))
        model.closeSheet()
        assertEquals(sheet.copy(isCloseRefused = true), model.state.value.sheet)
        model.closeSheet()
        assertEquals(PasswordLinkState(), model.state.value)
    }

    @Test
    fun anOpenSheetStopsTheNextLink() = keeperTest { room ->
        val model = room.links()
        val sheet = model.write(room.id("bob"))
        model.offerLink(room.id("cat"))
        model.offerCancel(room.id("bob"))
        assertEquals(PasswordLinkState(sheet = sheet), model.state.value)
    }

    @Test
    fun cancelsTheOpenLink() = keeperTest { room ->
        val readers = room.readers()
        val model = room.links()
        model.offerCancel(room.id("bob"))
        assertEquals(PasswordLinkState(), model.state.value)
        model.write(room.id("bob"))
        model.markCopied()
        model.closeSheet()
        model.offerCancel(room.id("bob"))
        assertNotNull(room.openLink("bob"))
        model.confirm()
        assertNull(room.openLink("bob"))
        assertNull(readers.strip("bob").linkExpiresAt)
    }

    @Test
    fun onlyAnActiveAccountOfAnotherReaderGetsALink() = keeperTest { room ->
        val model = room.links()
        room.server.accounts.setState(room.id("bob"), AccountState.OFF)
        room.store.accounts.refresh()
        for (id in listOf(room.id("ann"), room.id("bob"), "unknown")) {
            model.offerLink(id)
            model.confirm()
        }
        assertEquals(PasswordLinkState(), model.state.value)
        assertEquals(0, room.api.count("createPasswordLink"))
    }

    @Test
    fun aFailureHasAReasonAndNoLink() = keeperTest { room ->
        val readers = room.readers()
        val model = room.links()
        room.api.reject("createPasswordLink", apiError(409, ApiErrorCode.CONFLICT))
        model.offerLink(room.id("bob"))
        model.confirm()
        assertEquals(AdministrationProblem(ProblemKind.REJECTED, ApiErrorCode.CONFLICT), model.state.value.step.problem)

        // The link exists, but nobody can read it. The strip shows it, and the reader can make another one.
        room.api.lose("createPasswordLink", noConnection)
        model.offerLink(room.id("bob"))
        model.confirm()
        assertEquals(ProblemKind.UNCONFIRMED, model.state.value.step.problem?.kind)
        assertNull(model.state.value.sheet)
        assertNotNull(readers.strip("bob").linkExpiresAt)
    }

    /** No state object of the app has the link after a sign-out, and none had it when the card for the next reader came. */
    @Test
    fun theLinkIsGoneBeforeTheNextCardComes() = keeperTest { room ->
        val model = room.links()
        val link = model.write(room.id("bob")).link
        val sheets = mutableListOf<WrittenLink?>()
        val _ = room.session.onEachPhase { sheets += model.state.value.sheet }
        sheets.clear()
        room.signOut()
        assertEquals(listOf<WrittenLink?>(null), sheets)
        assertEquals(PasswordLinkState(), model.state.value)
        for (state in room.allStates() + model.state.value) assertFalse(link in state.toString())
    }

    @Test
    fun theLinkIsGoneAtTheEndOfTheSession() = keeperTest { room ->
        val model = room.links()
        model.write(room.id("bob"))
        room.server.endSession()
        room.store.accounts.refresh()
        assertEquals(PasswordLinkState(), model.state.value)
    }

    @Test
    fun theLinkIsGoneWithTheRole() = keeperTest { room ->
        val model = room.links()
        model.write(room.id("bob"))
        room.setRole("ann", AccountRole.MEMBER)
        room.store.accounts.refresh()
        assertEquals(PasswordLinkState(), model.state.value)
    }

    /** Each call shows the state again. So a link that the object keeps without showing it is found too. */
    private fun PasswordLinkViewModel.assertNoLink() {
        assertNull(state.value.sheet)
        markCopied()
        assertNull(state.value.sheet)
    }

    /** The server made the link, and its answer comes after the change of the reader. */
    @Test
    fun aLateLinkGoesToNobody() = keeperTest { room ->
        val model = room.links()
        val gate = room.api.stop("createPasswordLink")
        model.offerLink(room.id("bob"))
        model.confirm()
        room.store.follow(null)
        gate.complete(Unit)
        assertNotNull(room.openLink("bob"))
        model.assertNoLink()
        room.store.follow(room.server.auth.me())
        assertNull(model.state.value.sheet)
    }

    /** The answer with the link is there, and the reader signs out while the ledger loads after it. */
    @Test
    fun aSignOutDuringTheLoadAfterTheLinkRemovesIt() = keeperTest { room ->
        val model = room.links()
        val gate = room.api.stop("getAccounts")
        model.offerLink(room.id("bob"))
        model.confirm()
        assertNotNull(room.openLink("bob"))
        room.signOut()
        gate.complete(Unit)
        model.assertNoLink()
        room.signIn("ann")
        assertNull(model.state.value.sheet)
    }

    @Test
    fun aClosedObjectKeepsNoLink() = keeperTest { room ->
        val open = room.links()
        open.write(room.id("bob"))
        open.close()
        assertEquals(PasswordLinkState(), open.state.value)

        val waiting = room.links()
        val gate = room.api.stop("createPasswordLink")
        waiting.offerLink(room.id("cat"))
        waiting.confirm()
        waiting.close()
        gate.complete(Unit)
        waiting.assertNoLink()
    }

    @Test
    fun noTextOfTheStateHasTheLink() = keeperTest { room ->
        val model = room.links()
        val link = model.write(room.id("bob")).link
        assertFalse(link in model.state.value.toString())
        assertFalse(link.substringAfter("code=") in model.state.value.toString())
    }
}
