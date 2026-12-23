package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.friends.v1.FriendCondition
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlinx.rpc.grpc.GrpcStatusCode

/** An administrator turned an account off: its friends see a pause, and nothing arrives or leaves. */
class AccountStateTest {
    private suspend fun Person.condition() = view().friends.single().condition

    private suspend fun Person.visitFriend() = visit(view().friends.single().id).closed()

    @Test
    fun aFriendOnThisInstanceSeesAPause() = federationTest {
        val ann = person("ann")
        val bob = person("bob")
        val book = FakeBook()
        bob.owner.setBooks { listOf(book) }
        befriend(ann, bob)
        val friend = ann.friendId("bob")
        assertEquals(FriendCondition.OPEN, ann.condition())
        assertNull(ann.visitFriend())

        bob.owner.isOff = true
        assertEquals(FriendCondition.PAUSED, ann.condition())
        assertEquals(RoomClosedReason.PAUSED, ann.visitFriend())
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { ann.cover(friend, book.id) }
        assertStatus(GrpcStatusCode.NOT_FOUND) { bob.view() }
        assertStatus(GrpcStatusCode.NOT_FOUND) { bob.invite() }
        assertStatus(GrpcStatusCode.NOT_FOUND) { bob.send("cat") }

        bob.owner.isOff = false
        assertEquals(FriendCondition.OPEN, ann.condition())
        assertNull(ann.visitFriend())
        ann.cover(friend, book.id)

        // The end of the friendship wins over the pause.
        bob.owner.isOff = true
        ann.removeFriend("bob")
        assertEquals(RoomClosedReason.NOT_FRIENDS, ann.visit(friend).closed())
        assertStatus(GrpcStatusCode.NOT_FOUND) { ann.cover(friend, book.id) }
    }

    @Test
    fun thePauseComesAlsoDuringAVisit() = federationTest {
        val ann = person("ann")
        val bob = person("bob")
        bob.owner.setBooks { listOf(FakeBook()) }
        befriend(ann, bob)
        library.beforeCounter = { bob.owner.isOff = true }
        val visit = ann.visit(ann.friendId("bob"))
        assertEquals(RoomClosedReason.PAUSED, visit.closed())
        assertEquals(emptyList(), visit.pages)
    }

    @Test
    fun aRequestToAnAccountThatIsOffHasNoEffect() = federationTest {
        val ann = person("ann")
        val bob = person("bob")
        val code = bob.invite()
        bob.owner.isOff = true
        for (invite in listOf(null, code)) assertEquals(listOf("bob"), ann.send("bob", invite).sentRequests.map { it.address.userName })
        bob.owner.isOff = false
        assertEquals(0, bob.view().letters.size + bob.view().friends.size)
        // The link wasn't used.
        ann.send("bob", code)
        assertEquals(listOf("ann"), bob.view().friends.map { it.address.userName })
    }

    @Test
    fun anOwnRequestStaysOpen() = federationTest {
        val ann = person("ann")
        val bob = person("bob")
        bob.send("ann")
        bob.owner.isOff = true
        ann.acceptFrom("bob")
        assertEquals(FriendCondition.PAUSED, ann.condition())
        bob.owner.isOff = false
        assertEquals(FriendCondition.OPEN, bob.condition())
    }

    @Test
    fun aFriendOnAnotherInstanceSeesAPause() = twoInstances {
        kim.owner.setBooks { listOf(FakeBook()) }
        befriend()
        assertNull(ann.visitFriend())
        kim.owner.isOff = true
        // The check of the friendship finds the state before the first read of the library.
        assertEquals(RoomClosedReason.PAUSED, ann.visitFriend())
        assertEquals(0, kim.owner.refusedReads)
        assertEquals(FriendCondition.PAUSED, ann.condition())
        // The administrator can do it during the read too.
        kim.owner.isOff = false
        b.library.beforeCounter = { kim.owner.isOff = true }
        assertEquals(RoomClosedReason.PAUSED, ann.visitFriend())
        b.library.beforeCounter = {}

        kim.owner.isOff = false
        assertNull(ann.visitFriend())
        assertEquals(FriendCondition.OPEN, ann.condition())

        // The friend can still end the friendship.
        kim.owner.isOff = true
        ann.removeFriend("kim")
        settle()
        kim.owner.isOff = false
        assertEquals(emptyList(), kim.view().friends)
    }

    @Test
    fun messagesOfAnAccountThatIsOffWait() = twoInstances {
        val lee = b.person("lee")
        kim.send("ann@a.example")
        kim.owner.isOff = true
        lee.send("ann@a.example")
        settle()
        assertEquals(listOf("lee"), ann.view().letters.map { it.address.userName })
        assertEquals(listOf("REQUEST"), b.outbox())
        assertEquals(listOf(0), b.select("SELECT failures FROM outbox") { it.getInt(1) })

        kim.owner.isOff = false
        settle()
        assertEquals(setOf("lee", "kim"), ann.view().letters.map { it.address.userName }.toSet())
        assertEquals(emptyList(), b.outbox())
    }

    @Test
    fun aRequestFromAnotherInstanceHasNoEffect() = twoInstances {
        val invite = kim.createInvite().ticket
        kim.owner.isOff = true
        ann.send("kim@b.example", invite.code, invite.keyId)
        settle()
        assertEquals(1, ann.view().sentRequests.size)
        kim.owner.isOff = false
        settle()
        assertEquals(0, kim.view().letters.size + kim.view().friends.size)
        ann.send("kim@b.example", invite.code, invite.keyId)
        settle()
        assertEquals(1, kim.view().friends.size)
    }
}
