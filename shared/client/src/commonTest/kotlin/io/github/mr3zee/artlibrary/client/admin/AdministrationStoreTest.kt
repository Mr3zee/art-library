package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.client.session.SessionPhase
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

/** The store and the view models when the reader or the role changes. */
class AdministrationStoreTest {
    private val empty: List<Any?> = listOf(
        ReadersState(), PasswordLinkState(), SignalBoxState(), KeyCabinetState(), NewReadersState(), BrassKeyState(), OpenInvitesState(),
        Answer<Any>(), Answer<Any>(), Answer<Any>(), Answer<Any>(), Answer<Any>(),
    )

    /** Fills everything: a first motion in each object, an open invite, results of the self-test, and an open link. */
    private suspend fun fill(room: KeeperRoom): () -> List<Any?> {
        val readers = room.readers()
        val links = room.links()
        val box = room.box()
        val cabinet = room.cabinet()
        val sign = room.sign()
        val key = room.key()
        room.server.auth.createInvite()
        val invites = room.invites()
        invites.offerCancel(invites.state.value.slips.orEmpty().single().id)
        sign.offer(RegistrationMode.CLOSED)
        readers.act(room.id("cat"), ReaderAction.TURN_OFF)
        box.runTest()
        box.offerMode(FederationMode.OFF)
        cabinet.offer(KeyAction.REPLACE)
        links.offerLink(room.id("bob"))
        links.confirm()
        val states: () -> List<Any?> = { listOf<AdministrationViewModel<*>>(readers, links, box, cabinet, sign, key, invites).map { it.state.value } + room.allStates() }
        assertEquals(empty.size, states().size)
        for ((state, nothing) in states() zip empty) assertTrue(state != nothing)
        return states
    }

    @Test
    fun everythingIsGoneBeforeTheNextCardComes() = keeperTest { room ->
        val states = fill(room)
        val seen = mutableListOf<List<Any?>>()
        val _ = room.session.onEachPhase { if (it !is SessionPhase.SignedIn) seen += states() }
        room.signOut()
        assertEquals(listOf(empty), seen)
        val calls = room.api.calls.size
        room.store.accounts.refresh()
        assertEquals(calls, room.api.calls.size)
    }

    @Test
    fun theNextReaderGetsNothing() = keeperTest { room ->
        val states = fill(room)
        room.signOut()
        room.signIn("bob")
        assertEquals(empty, states())
    }

    /** Another tab signed in as somebody else, and the app finds it with its next call. */
    @Test
    fun anotherReaderInAnotherTabGetsNothing() = keeperTest { room ->
        val states = fill(room)
        val seen = mutableListOf<List<Any?>>()
        val _ = room.session.onEachPhase { if ((it as? SessionPhase.SignedIn)?.account?.userName == "bob") seen += states() }
        room.server.state.signedIn = room.server.state.accounts.getValue("bob")
        room.session.friends.refresh()
        assertEquals(empty, seen.first())
        assertEquals(empty, states())
    }

    @Test
    fun theEndOfTheSessionRemovesEverything() = keeperTest { room ->
        val states = fill(room)
        room.server.endSession()
        room.store.settings.refresh()
        assertIs<SessionPhase.SignedOut>(room.session.state.value.phase)
        assertEquals(empty, states())
    }

    /** The server answers 403. The app drops the data and asks for the role, so the room can take the key away. */
    @Test
    fun aLostRoleRemovesEverything() = keeperTest { room ->
        val states = fill(room)
        room.setRole("ann", AccountRole.MEMBER)
        room.store.contacts.refresh()
        assertEquals(AccountRole.MEMBER, assertIs<SessionPhase.SignedIn>(room.session.state.value.phase).account.role)
        assertEquals(empty, states())
        val calls = room.api.calls.size
        room.store.settings.refresh()
        assertEquals(calls, room.api.calls.size)
    }

    /** The data goes away with the 403. It doesn't wait for the answer about the role. */
    @Test
    fun aRefusedCallRemovesEverythingWithoutTheNewRole() = keeperTest { room ->
        val states = fill(room)
        room.setRole("ann", AccountRole.MEMBER)
        room.api.reject("me", noConnection)
        room.store.contacts.refresh()
        assertEquals(empty, states())
    }

    @Test
    fun withoutTheRoleNoCallStarts() = keeperTest { room ->
        room.signOut()
        room.signIn("bob")
        assertEquals(Reply.Late, room.store.ask { error("A call started.") })
    }

    /** Another call of the app finds the new role first. */
    @Test
    fun aNewRoleWithoutAFailedCallRemovesEverything() = keeperTest { room ->
        val states = fill(room)
        room.setRole("ann", AccountRole.MEMBER)
        room.session.friends.refresh()
        assertEquals(empty, states())
    }

    @Test
    fun loadsForAReaderWhoBecomesAdministrator() = keeperTest { room ->
        room.signOut()
        room.signIn("bob")
        val readers = room.readers()
        assertEquals(ReadersState(), readers.state.value)
        room.setRole("bob", AccountRole.ADMINISTRATOR)
        room.session.friends.refresh()
        assertEquals(3, readers.state.value.strips.size)
        assertTrue(readers.strip("bob").isOwn)
    }

    /** The answers belong to the last reader. */
    @Test
    fun anAnswerAfterTheSignOutGoesToNobody() = keeperTest { room ->
        val gates = listOf("getAccounts", "getContacts", "getSettings", "getOpenInvites", "instance").map(room.api::stop)
        val readers = room.readers()
        val invites = room.invites()
        assertTrue(readers.state.value.isLoading && invites.state.value.isLoading)
        room.signOut()
        room.signIn("bob")
        for (gate in gates) gate.complete(Unit)
        assertEquals(ReadersState(), readers.state.value)
        assertEquals(OpenInvitesState(), invites.state.value)
        assertEquals(empty.takeLast(5), room.allStates())
    }

    /** The second change waits for the first one, and the reader changes in between. */
    @Test
    fun aWaitingChangeOfTheLastReaderNeverStarts() = keeperTest { room ->
        val readers = room.readers()
        val box = room.box()
        val cabinet = room.cabinet()
        val gate = room.api.stop("setMode")
        box.offerMode(FederationMode.OFF)
        box.confirmMode()
        cabinet.offer(KeyAction.REPLACE)
        cabinet.confirm()
        assertEquals(3, readers.state.value.strips.size)
        room.signOut()
        room.signIn("ann")
        gate.complete(Unit)
        assertEquals(0, room.api.count("rotateKey"))
    }

    @Test
    fun aProblemOfOnePartLeavesTheOthersAlone() = keeperTest { room ->
        room.api.reject("getSettings", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        val readers = room.readers()
        assertEquals(3, readers.state.value.strips.size)
        assertEquals(null, room.store.settings.state.value.value)
    }
}
