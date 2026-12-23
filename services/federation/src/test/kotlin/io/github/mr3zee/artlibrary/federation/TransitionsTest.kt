package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.federation.friends.ConfirmResult
import io.github.mr3zee.artlibrary.federation.friends.EndResult
import io.github.mr3zee.artlibrary.federation.friends.FriendRequest
import io.github.mr3zee.artlibrary.federation.friends.Friendship
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.ACTIVE
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.CONFIRMING
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.DECLINED
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.RECEIVED
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.SENT
import io.github.mr3zee.artlibrary.federation.friends.makePlaceForRequest
import io.github.mr3zee.artlibrary.federation.friends.nobody
import io.github.mr3zee.artlibrary.federation.friends.ReadResult
import io.github.mr3zee.artlibrary.federation.friends.ReceivedRequest
import io.github.mr3zee.artlibrary.federation.friends.Recipient
import io.github.mr3zee.artlibrary.federation.friends.Records
import io.github.mr3zee.artlibrary.federation.friends.accept
import io.github.mr3zee.artlibrary.federation.friends.endForInvalidInvite
import io.github.mr3zee.artlibrary.federation.friends.receive
import io.github.mr3zee.artlibrary.federation.friends.receiveConfirm
import io.github.mr3zee.artlibrary.federation.friends.receiveConfirmAnswer
import io.github.mr3zee.artlibrary.federation.friends.receiveEnd
import io.github.mr3zee.artlibrary.federation.friends.receiveRead
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant
import kotlin.uuid.Uuid

/** Each cell of the table "Messages and states" in `docs/federation.md`. */
class TransitionsTest {
    private val now = Instant.parse("2026-12-22T10:00:00Z")
    private val key = InstanceKey.generate().publicKey
    private val otherKey = InstanceKey.generate().publicKey
    private val old = Uuid.parse("00000000-0000-0000-0000-0000000000f0")
    private val new = Uuid.parse("00000000-0000-0000-0000-000000000001")
    private val superseded = Uuid.parse("00000000-0000-0000-0000-000000000002")
    private val kim = FriendAddress("kim", "b.example")

    private fun record(state: FriendshipState, id: Uuid = old, supersededId: Uuid? = null, isWaiting: Boolean = false) = Friendship(
        id = Uuid.random(), friendshipId = id, accountId = Uuid.random(), friend = kim, friendAccountId = null,
        displayName = if (state == SENT) null else "Kim", state = state, isOwnRequest = state == SENT, startedAt = now - 10.days,
        expiresAt = if (state == ACTIVE) null else now + 20.days, supersededId = supersededId, key = key, isWaiting = isWaiting,
    )

    private fun receive(
        main: Friendship?,
        waiting: Friendship? = null,
        signedBy: InstancePublicKey = key,
        hasInvite: Boolean = false,
        account: Uuid = Uuid.random(),
        isBlocking: Boolean = false,
        isSeen: Boolean = false,
        friends: Int = 0,
        requests: Int = 0,
        ofOwner: Int = 0,
        hasUnconfirmedLink: Boolean = false,
    ): ReceivedRequest = Recipient(account, Records(main, waiting), isBlocking, isSeen, hasInvite, hasUnconfirmedLink, friends, requests, ofOwner)
        .receive(FriendRequest(new, kim, "New Kim", senderId = null, signedBy, now))

    private fun Records.receiveConfirm(id: Uuid, other: Uuid? = null, signedBy: InstancePublicKey = key) =
        receiveConfirm(id, other, signedBy, "Kim", now)

    /** The statement that stores a request is the same for each recipient without an agreement (P-046). */
    private fun ReceivedRequest.single(): Friendship {
        assertNull(agreed)
        assertTrue(!usesInvite)
        return rows.single()
    }

    // The invite link of an own request isn't valid (P-058).

    @Test
    fun invalidInviteEndsOnlyTheRequestThatHasIt() {
        val sent = record(SENT)
        val waiting = record(RECEIVED, id = new, isWaiting = true)
        val rows = Records(sent, waiting).endForInvalidInvite(old, now)
        assertEquals(listOf(FriendshipState.ENDED to true, RECEIVED to false), rows.map { it.state to it.hasInvalidInvite })
        // For a message, the ended request is no record.
        val after = Records(sent).let { it.after(it.endForInvalidInvite(old, now)) }
        assertEquals(Records(null), after)
        assertEquals(RECEIVED, receive(after.main).single().state)
        assertEquals(ConfirmResult.NotFound, after.receiveConfirm(old))

        assertEquals(emptyList(), Records(sent).endForInvalidInvite(new, now))
        for (state in listOf(RECEIVED, DECLINED, CONFIRMING, ACTIVE)) {
            assertEquals(emptyList(), Records(record(state)).endForInvalidInvite(old, now), "$state")
        }
        assertEquals(emptyList(), Records(null).endForInvalidInvite(old, now))
    }

    // RequestFriendship.

    @Test
    fun requestWithoutARecord() {
        val letter = receive(null).single()
        assertEquals(Triple(RECEIVED, new, now + 30.days), Triple(letter.state, letter.friendshipId, letter.expiresAt))
        assertEquals(key, letter.key)

        val invited = receive(null, hasInvite = true)
        assertTrue(invited.usesInvite)
        assertEquals(CONFIRMING to new, invited.agreed?.let { it.state to it.friendshipId })
    }

    @Test
    fun requestWithoutEffect() {
        val nothing = listOf(
            receive(null, account = nobody("kim")),
            receive(null, isBlocking = true),
            receive(null, isBlocking = true, hasInvite = true),
            receive(null, isSeen = true, hasInvite = true),
            receive(null, requests = FriendLimits.MAX_WAITING_REQUESTS),
            receive(null, ofOwner = 10),
        )
        for (result in nothing) assertEquals(FriendshipState.ENDED, result.single().state)
        // An invite needs no place in the list, but a place for a friend.
        assertEquals(CONFIRMING, receive(null, hasInvite = true, requests = 100, ofOwner = 10).agreed?.state)
        assertEquals(RECEIVED, receive(null, hasInvite = true, friends = FriendLimits.MAX_FRIENDS).single().state)
    }

    @Test
    fun requestForASentOne() {
        val sent = record(SENT)
        for (hasInvite in listOf(false, true)) {
            val result = receive(sent, hasInvite = hasInvite, friends = FriendLimits.MAX_FRIENDS)
            val agreed = result.agreed!!
            assertEquals(listOf(agreed), result.rows)
            assertEquals(listOf(CONFIRMING, new, old, sent.id), listOf(agreed.state, agreed.friendshipId, agreed.supersededId, agreed.id))
            assertEquals(hasInvite, result.usesInvite)
        }
    }

    /** The own request has an invite link, and the document doesn't have its key. */
    @Test
    fun requestFromAnotherInstanceThanTheOneOfTheLink() {
        val sent = record(SENT)
        for (hasInvite in listOf(false, true)) {
            val letter = receive(sent, hasInvite = hasInvite, hasUnconfirmedLink = true).single()
            assertEquals(Triple(RECEIVED, new, true), Triple(letter.state, letter.friendshipId, letter.isWaiting))
            assertNotEquals(sent.id, letter.id)
        }
        // The next request uses the same letter, and a declined one stays quiet.
        for (state in listOf(RECEIVED, DECLINED)) {
            val waiting = record(state, superseded, isWaiting = true)
            assertEquals(Triple(waiting.id, new, state), receive(sent, waiting, hasUnconfirmedLink = true).single().let { Triple(it.id, it.friendshipId, it.state) })
        }
    }

    @Test
    fun newRequestNextToALetter() {
        fun places(main: Friendship?, waiting: Friendship? = null) = Records(main, waiting).let { it.after(it.makePlaceForRequest(now)).main?.id }
        val letter = record(RECEIVED)
        val waiting = record(RECEIVED, new, isWaiting = true)
        assertTrue(Records(letter).makePlaceForRequest(now).single().isWaiting)
        assertEquals(letter.id, places(letter))
        assertEquals(waiting.id, places(letter, waiting))
        assertEquals(letter.id, places(letter, waiting.copy(state = DECLINED)))
        for (state in listOf(SENT, DECLINED)) assertEquals(null, places(record(state)), "$state")
        assertEquals(emptyList(), Records(null).makePlaceForRequest(now))
    }

    @Test
    fun requestForAReceivedOne() {
        val before = record(RECEIVED)
        val letter = receive(before).single()
        assertEquals(before.copy(friendshipId = new, displayName = "New Kim", expiresAt = now + 30.days), letter)
        assertEquals(CONFIRMING, receive(before, hasInvite = true).agreed?.state)
    }

    @Test
    fun requestForADeclinedOneStaysQuiet() {
        val before = record(DECLINED).copy(isCanceled = true)
        assertEquals(before.copy(friendshipId = new, displayName = "New Kim", isCanceled = false), receive(before).single())
        assertEquals(CONFIRMING, receive(before, hasInvite = true).agreed?.state)
    }

    @Test
    fun requestForAConfirmingOne() {
        val before = record(CONFIRMING, supersededId = superseded)
        val letter = receive(before).single()
        assertEquals(Triple(RECEIVED, new, null), Triple(letter.state, letter.friendshipId, letter.supersededId))
        val invited = receive(before, hasInvite = true).agreed!!
        assertEquals(Triple(CONFIRMING, new, null), Triple(invited.state, invited.friendshipId, invited.supersededId))
    }

    @Test
    fun requestForAFriendIsNeverAccepted() {
        val friend = record(ACTIVE)
        val letter = receive(friend).single()
        assertTrue(letter.isWaiting && letter.state == RECEIVED && letter.id != friend.id)
        // The next one uses the same letter.
        val waiting = record(RECEIVED, superseded, isWaiting = true)
        assertEquals(waiting.id to new, receive(friend, waiting).single().let { it.id to it.friendshipId })
        // After a decline, no new letter arrives.
        assertEquals(DECLINED, receive(friend, waiting.copy(state = DECLINED)).single().state)

        val invited = receive(friend, waiting, hasInvite = true)
        assertEquals(listOf(FriendshipState.ENDED, FriendshipState.ENDED, CONFIRMING), invited.rows.map { it.state })
        assertNotEquals(friend.id, invited.agreed?.id)
    }

    @Test
    fun requestWithAnotherKeyIsNeverAnAgreement() {
        for (state in listOf(SENT, RECEIVED, DECLINED, CONFIRMING, ACTIVE)) for (hasInvite in listOf(false, true)) {
            val before = record(state)
            val letter = receive(before, signedBy = otherKey, hasInvite = hasInvite).single()
            assertTrue(letter.isWaiting && letter.state == RECEIVED && letter.key == otherKey && letter.id != before.id, "$state")
        }
        // A third key makes a new letter, also after a decline.
        val waiting = record(DECLINED, superseded, isWaiting = true)
        val letter = receive(record(SENT).copy(key = otherKey), waiting.copy(key = InstanceKey.generate().publicKey)).single()
        assertEquals(RECEIVED to key, letter.state to letter.key)
    }

    // ConfirmFriendship.

    @Test
    fun confirmation() {
        for (state in listOf(null, RECEIVED, DECLINED, CONFIRMING)) {
            assertEquals(ConfirmResult.NotFound, Records(state?.let(::record)).receiveConfirm(old), "$state")
        }
        for (state in listOf(SENT, ACTIVE)) assertEquals(ConfirmResult.NotFound, Records(record(state)).receiveConfirm(new), "$state")

        val sent = record(SENT)
        val confirmed = assertIs<ConfirmResult.Active>(Records(sent).receiveConfirm(old, new))
        val active = confirmed.rows.single()
        assertEquals(old, confirmed.id)
        assertEquals(listOf(ACTIVE, old, new, null, sent.id), listOf(active.state, active.friendshipId, active.supersededId, active.expiresAt, active.id))

        val again = assertIs<ConfirmResult.Active>(Records(record(ACTIVE, supersededId = superseded)).receiveConfirm(superseded))
        assertEquals(old to emptyList(), again.id to again.rows)
    }

    @Test
    fun crossedConfirmationsTakeTheSmallerId() {
        for ((id, other) in listOf(old to new, new to old)) {
            val result = assertIs<ConfirmResult.Active>(Records(record(CONFIRMING, id, other)).receiveConfirm(other, id))
            assertEquals(new, result.id)
            assertEquals(new to old, result.rows.single().let { it.friendshipId to it.supersededId })
        }
        // Not crossed: only one of the two IDs is known, or the other instance names no second one.
        assertEquals(ConfirmResult.NotFound, Records(record(CONFIRMING, old, new)).receiveConfirm(new))
        assertEquals(ConfirmResult.NotFound, Records(record(CONFIRMING, old, new)).receiveConfirm(new, superseded))
    }

    @Test
    fun confirmationWithAnotherKey() {
        for (state in listOf(SENT, ACTIVE)) {
            assertEquals(ConfirmResult.Paused, Records(record(state)).receiveConfirm(old, signedBy = otherKey), "$state")
            // Only for an ID that the record has.
            assertEquals(ConfirmResult.NotFound, Records(record(state)).receiveConfirm(new, signedBy = otherKey), "$state")
        }
        for (record in listOf(record(RECEIVED), record(DECLINED), record(CONFIRMING), record(CONFIRMING, supersededId = new))) {
            assertEquals(ConfirmResult.NotFound, Records(record).receiveConfirm(new, old, signedBy = otherKey), "${record.state}")
        }
    }

    // EndFriendship.

    @Test
    fun end() {
        assertEquals(EndResult.Unknown, Records(null).receiveEnd(old, key, now))
        for (state in listOf(SENT, RECEIVED, CONFIRMING, ACTIVE)) {
            val before = record(state, supersededId = superseded)
            assertEquals(EndResult.Unknown, Records(before).receiveEnd(new, key, now))
            for (id in listOf(old, superseded)) {
                val row = assertIs<EndResult.Done>(Records(before).receiveEnd(id, key, now)).rows.single()
                assertEquals(FriendshipState.ENDED to null, row.state to row.displayName)
            }
        }
        val declined = assertIs<EndResult.Done>(Records(record(DECLINED)).receiveEnd(old, key, now)).rows.single()
        assertEquals(DECLINED to true, declined.state to declined.isCanceled)
    }

    @Test
    fun endWithAnotherKey() {
        for (state in listOf(SENT, ACTIVE)) {
            assertEquals(EndResult.Paused, Records(record(state)).receiveEnd(old, otherKey, now), "$state")
        }
        for (state in listOf(RECEIVED, DECLINED, CONFIRMING)) {
            assertEquals(emptyList(), assertIs<EndResult.Done>(Records(record(state)).receiveEnd(old, otherKey, now)).rows, "$state")
        }
    }

    @Test
    fun endKeepsTheLetterOfTheOtherRequest() {
        val waiting = record(RECEIVED, new, isWaiting = true)
        val friend = record(ACTIVE)
        val rows = assertIs<EndResult.Done>(Records(friend, waiting).receiveEnd(old, key, now)).rows
        assertEquals(Records(waiting.copy(isWaiting = false)), Records(friend, waiting).after(rows))
        // The end of the letter leaves the friendship.
        val canceled = assertIs<EndResult.Done>(Records(friend, waiting).receiveEnd(new, key, now)).rows
        assertEquals(Records(friend), Records(friend, waiting).after(canceled))
        assertEquals(emptyList(), assertIs<EndResult.Done>(Records(friend, waiting).receiveEnd(new, otherKey, now)).rows)
    }

    // A read.

    @Test
    fun read() {
        fun read(main: Friendship?, id: Uuid = old, signedBy: InstancePublicKey = key, isPaused: Boolean = false) =
            Records(main).receiveRead(id, signedBy, isPaused)
        for (state in listOf(null, SENT, RECEIVED, DECLINED)) for (signedBy in listOf(key, otherKey)) for (isPaused in listOf(false, true)) {
            assertEquals(ReadResult.NotFriends, read(state?.let(::record), signedBy = signedBy, isPaused = isPaused).result, "$state")
        }
        assertEquals(ReadResult.NotFriends, read(record(ACTIVE), id = new).result)
        assertIs<ReadResult.Allowed>(read(record(ACTIVE)).result)
        assertEquals(ReadResult.Paused, read(record(ACTIVE), isPaused = true).result)
        assertEquals(ReadResult.Paused, read(record(ACTIVE), signedBy = otherKey).result)
        // The state comes before the key, so another key shows nothing about an accepted request.
        val hidden = read(record(CONFIRMING), signedBy = otherKey)
        assertEquals(ReadResult.NotFriends to emptyList(), hidden.result to hidden.rows)
        val first = read(record(CONFIRMING, supersededId = new), id = new)
        assertIs<ReadResult.Allowed>(first.result)
        assertEquals(Triple(ACTIVE, new, old), first.rows.single().let { Triple(it.state, it.friendshipId, it.supersededId) })
        assertEquals(ReadResult.Paused, read(record(CONFIRMING), isPaused = true).result)
    }

    // The answers to the own confirmation.

    @Test
    fun answerToTheConfirmation() {
        val confirming = Records(record(CONFIRMING, supersededId = superseded))
        fun answer(records: Records, commonId: Uuid?, id: Uuid = old) = records.receiveConfirmAnswer(id, superseded, commonId, now)
        assertEquals(ACTIVE to old, answer(confirming, old).single().let { it.state to it.friendshipId })
        assertEquals(superseded to old, answer(confirming, superseded).single().let { it.friendshipId to it.supersededId })
        assertEquals(FriendshipState.ENDED, answer(confirming, commonId = null).single().state)
        // An ID that nobody asked for, and an answer about an older friendship.
        assertEquals(emptyList(), answer(confirming, new))
        assertEquals(emptyList(), answer(confirming, commonId = null, id = new))
        // The record has the ID, and the message didn't.
        assertEquals(emptyList(), confirming.receiveConfirmAnswer(old, superseded = null, commonId = superseded, now))
        for (state in listOf(SENT, RECEIVED, DECLINED)) assertEquals(emptyList(), answer(Records(record(state)), commonId = null), "$state")
        assertEquals(emptyList(), answer(Records(null), commonId = null))
    }

    // The user accepts a letter next to a record.

    @Test
    fun acceptanceOfAWaitingRequestEndsTheOldRecord() {
        val waiting = record(RECEIVED, new, isWaiting = true).copy(key = otherKey)
        for (state in listOf(SENT, RECEIVED, DECLINED, CONFIRMING, ACTIVE)) {
            val before = Records(record(state), waiting)
            val rows = before.accept(waiting, otherKey, now)
            val after = checkNotNull(before.after(rows).main)
            assertEquals(Triple(CONFIRMING, new, otherKey), Triple(after.state, after.friendshipId, after.key))
            assertNull(before.after(rows).waiting)
            // The ID of an own request stays. A friend gets a new one.
            assertEquals(if (state == SENT) before.main?.id else waiting.id, after.id)
            assertEquals(setOf(old), before.idsThatEndWith(rows))
            assertEquals(rows.size, rows.map { it.friendshipId }.toSet().size)
        }
    }
}
