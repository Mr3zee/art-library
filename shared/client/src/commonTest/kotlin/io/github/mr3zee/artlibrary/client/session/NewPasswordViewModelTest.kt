package io.github.mr3zee.artlibrary.client.session

import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.admin.KeeperRoom
import io.github.mr3zee.artlibrary.client.admin.keeperTest
import io.github.mr3zee.artlibrary.domain.AccountLimits
import kotlinx.coroutines.test.runCurrent
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.hours

private const val NEW_PASSWORD = "a new horse"
private val REFUSED = NewPasswordState(NewPasswordStep.REFUSED, problem = ClientMessages.valuePasswordLinkUsed())

class NewPasswordViewModelTest {
    /** The administrator `ann` makes a link for [name]. */
    private suspend fun KeeperRoom.linkFor(name: String): String = server.accounts.createPasswordLink(id(name)).link

    private fun KeeperRoom.card(address: String) = newPassword(address)

    private fun NewPasswordViewModel.send(password: String = NEW_PASSWORD) {
        type(password)
        submit()
    }

    private val KeeperRoom.signedIn get() = assertIs<SessionPhase.SignedIn>(session.state.value.phase).account.userName

    @Test
    fun aLinkSetsTheNewPasswordAndStartsNoSession() = keeperTest { room ->
        val link = room.linkFor("bob")
        room.signOut()
        val card = room.card(link)
        card.send()
        assertEquals(NewPasswordState(NewPasswordStep.DONE), card.state.value)
        assertIs<SessionPhase.SignedOut>(room.session.state.value.phase)
        room.session.signIn(LoginRequest("bob", NEW_PASSWORD))
        assertEquals("bob", room.signedIn)
    }

    @Test
    fun anotherReaderStaysSignedIn() = keeperTest { room ->
        val card = room.card(room.linkFor("bob"))
        card.send()
        assertEquals(NewPasswordStep.DONE, card.state.value.step)
        assertEquals("ann", room.signedIn)
    }

    @Test
    fun theSessionOfTheSameReaderEnds() = keeperTest { room ->
        val link = room.linkFor("bob")
        room.signOut()
        room.signIn("bob")
        room.card(link).send()
        testScheduler.runCurrent()
        assertIs<SessionPhase.SignedOut>(room.session.state.value.phase)
    }

    @Test
    fun eachLinkWithoutAnEffectGetsTheSameWords() = keeperTest { room ->
        val used = room.linkFor("bob")
        room.card(used).send()
        val replaced = room.linkFor("bob")
        val canceled = room.linkFor("bob")
        room.server.accounts.cancelPasswordLink(room.id("bob"))
        val old = room.linkFor("cat")
        testScheduler.advanceTimeBy(1.hours)
        val unknown = "https://a.example/password#code=${"x".repeat(43)}"
        for (link in listOf(used, replaced, canceled, old, unknown)) {
            val card = room.card(link)
            card.send()
            assertEquals(REFUSED, card.state.value)
        }
    }

    @Test
    fun anIncompleteLinkIsRefusedWithoutACall() = keeperTest { room ->
        for (address in listOf("", "#code=", "#code=short", "https://a.example/password")) {
            val card = room.card(address)
            assertEquals(REFUSED, card.state.value)
            card.send()
            assertEquals(REFUSED, card.state.value)
        }
        assertEquals(0, room.api.count("usePasswordLink"))
    }

    @Test
    fun aShortPasswordStaysOnTheCardAndUsesNoLink() = keeperTest { room ->
        val card = room.card(room.linkFor("bob"))
        card.send("short")
        val problem = ClientMessages.cardPasswordTooShort(AccountLimits.PASSWORD_MIN_LENGTH)
        assertEquals(NewPasswordState(password = "short", problem = problem), card.state.value)
        assertEquals(0, room.api.count("usePasswordLink"))
        card.type("short, but longer")
        assertNull(card.state.value.problem)
    }

    @Test
    fun aSecondPushSendsNothing() = keeperTest { room ->
        val card = room.card(room.linkFor("bob"))
        val gate = room.api.stop("usePasswordLink")
        card.send()
        card.submit()
        card.type("another password")
        gate.complete(Unit)
        card.submit()
        assertEquals(1, room.api.count("usePasswordLink"))
        assertEquals(NewPasswordStep.DONE, card.state.value.step)
    }

    @Test
    fun afterALostAnswerTheCardSaysThatThePasswordCanBeSet() = keeperTest { room ->
        val card = room.card(room.linkFor("bob"))
        room.api.lose("usePasswordLink")
        card.send()
        assertEquals(NewPasswordState(password = NEW_PASSWORD, problem = ClientMessages.cardPasswordUnconfirmed()), card.state.value)
        card.submit()
        assertEquals(NewPasswordState(NewPasswordStep.REFUSED, problem = ClientMessages.cardLinkPerhapsUsed()), card.state.value)
    }

    @Test
    fun noTextOfTheStateHasThePassword() = keeperTest { room ->
        val card = room.card(room.linkFor("bob"))
        card.type(NEW_PASSWORD)
        assertFalse(NEW_PASSWORD in card.state.value.toString())
    }
}
