package io.github.mr3zee.artlibrary.federation

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.UnsynchronizedAppenderBase
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.federation.instance.FederationMode
import io.github.mr3zee.artlibrary.friends.v1.BlockTarget
import io.github.mr3zee.artlibrary.friends.v1.ConfirmNewLockRequest
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition
import io.github.mr3zee.artlibrary.friends.v1.Friends
import io.github.mr3zee.artlibrary.friends.v1.GetFriendsRequest
import io.github.mr3zee.artlibrary.friends.v1.InviteTicket
import io.github.mr3zee.artlibrary.friends.v1.LetterKind
import io.github.mr3zee.artlibrary.friends.v1.SendRequestRequest
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import org.slf4j.LoggerFactory
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.seconds
import kotlin.uuid.Uuid

/** The rules of `friends.proto` and each row of "Messages and states" that two users of one instance can reach. */
class FriendsServiceTest {
    private fun test(block: suspend TestFederation.(ann: Person, bob: Person, cat: Person) -> Unit) =
        federationTest { block(person("ann"), person("bob"), person("cat")) }

    private suspend fun assertNothing(vararg people: Person) {
        for (person in people) {
            val view = person.view()
            assertEquals(0, view.friends.size + view.sentRequests.size + view.letters.size, person.name)
        }
    }

    private suspend fun assertFriends(first: Person, second: Person) {
        for ((own, other) in listOf(first to second, second to first)) {
            val view = own.view()
            val friend = view.friends.single()
            assertEquals(other.name, friend.address.text)
            assertEquals(FriendCondition.OPEN, friend.condition)
            assertEquals(other.owner.displayName, friend.displayName)
            assertFalse(friend.presence.hasNewLock)
            assertEquals(0, view.sentRequests.size)
        }
    }

    /** Runs [action], and commits [change] right after the first statement of [action] that reads the friendships. */
    private suspend fun <T> withChangeAfterFirstRead(change: suspend () -> Unit, action: suspend () -> T): T {
        val isDone = AtomicBoolean()
        // Exposed logs a statement after it ran, on the thread of its transaction. So the transaction waits here for the change.
        val appender = object : UnsynchronizedAppenderBase<ILoggingEvent>() {
            override fun append(event: ILoggingEvent) {
                if ("FROM friendship" in event.formattedMessage && isDone.compareAndSet(false, true)) runBlocking { change() }
            }
        }
        val logger = LoggerFactory.getLogger("Exposed") as Logger
        val level = logger.level
        logger.level = Level.DEBUG
        logger.isAdditive = false
        logger.addAppender(appender.apply { start() })
        try {
            return action().also { assertTrue(isDone.get(), "No statement read the friendships") }
        } finally {
            logger.detachAppender(appender)
            logger.isAdditive = true
            logger.level = level
        }
    }

    private suspend fun Person.sent() = view().sentRequests.map { it.address.text }

    // Requests.

    @Test
    fun startsEmpty() = test { ann, _, _ ->
        val view = ann.view()
        assertEquals("ann", view.ownAddress.text)
        assertFalse(view.otherInstancesAllowed)
        assertNothing(ann)
        assertStatus(GrpcStatusCode.NOT_FOUND) { friends.getFriends(GetFriendsRequest { accountId = Uuid.random().toString() }) }
        assertStatus(GrpcStatusCode.NOT_FOUND) { friends.getFriends(GetFriendsRequest { accountId = "wrong" }) }
    }

    @Test
    fun requestBecomesLetterAndFriendship() = test { ann, bob, cat ->
        val sent = ann.send("bob").sentRequests.single()
        assertEquals("bob", sent.address.text)
        assertEquals(clock.now().epochSeconds, sent.sentAt.seconds)
        assertEquals((clock.now() + 30.days).epochSeconds, sent.expiresAt.seconds)

        val letter = bob.view().letters.single()
        assertEquals(Triple(LetterKind.FRIEND_REQUEST, "ann", "ANN"), Triple(letter.kind, letter.address.text, letter.displayName))
        assertEquals(clock.now().epochSeconds, letter.receivedAt.seconds)

        bob.accept(letter.id)
        assertFriends(ann, bob)
        assertNothing(cat)
        // The IDs stay.
        assertEquals(sent.id, ann.friendId("bob"))
        assertEquals(letter.id, bob.friendId("ann"))
        assertStatus(GrpcStatusCode.ALREADY_EXISTS) { ann.send("bob") }
        assertStatus(GrpcStatusCode.ALREADY_EXISTS) { bob.send("ann") }
        assertStatus(GrpcStatusCode.NOT_FOUND) { bob.accept(letter.id) }
    }

    @Test
    fun viewStaysCompleteWhenARecordEndsDuringIt() = test { ann, _, _ ->
        val id = ann.send("bob").sentRequests.single().id
        val view = withChangeAfterFirstRead({ ann.cancel(id) }) { ann.view() }
        assertEquals(id, view.sentRequests.single().id)
        assertNothing(ann)
    }

    @Test
    fun secondRequestChangesNothing() = test { ann, bob, _ ->
        val first = ann.send("bob")
        clock.advance(1.days)
        assertEquals(first, ann.send("bob"))
        assertEquals(1, bob.view().letters.size)
    }

    @Test
    fun requestWithWrongInviteReplacesRequestInTheSameLetter() = test { ann, bob, _ ->
        val first = ann.send("bob").sentRequests.single()
        val letter = bob.view().letters.single()
        clock.advance(10.days)
        ann.owner.rename("Ann B.")
        val second = ann.send("bob", invite = "a".repeat(26)).sentRequests.single()
        assertNotEquals(first.id, second.id)
        assertEquals((clock.now() + 30.days).epochSeconds, second.expiresAt.seconds)
        assertStatus(GrpcStatusCode.NOT_FOUND) { ann.cancel(first.id) }

        val same = bob.view().letters.single()
        assertEquals(letter.id to "Ann B.", same.id to same.displayName)
        assertEquals(letter.receivedAt, same.receivedAt)
        clock.advance(25.days)
        assertEquals(1, bob.view().letters.size)
        bob.accept(letter.id)
        assertFriends(ann, bob)
        assertEquals(second.id, ann.friendId("bob"))
    }

    @Test
    fun oppositeRequestAcceptsTheWaitingOne() = test { ann, bob, _ ->
        val request = ann.send("bob").sentRequests.single().id
        val letter = bob.view().letters.single().id
        assertEquals(0, bob.send("ann").letters.size)
        assertFriends(ann, bob)
        assertEquals(request to letter, ann.friendId("bob") to bob.friendId("ann"))
    }

    /** Bob has no record, because the request of Ann had no effect. His request then meets her SENT. */
    @Test
    fun requestToWaitingSenderMakesFriendship() = test { ann, bob, _ ->
        bob.block("ann")
        val request = ann.send("bob").sentRequests.single().id
        bob.unblockAll()
        assertNothing(bob)
        bob.send("ann")
        assertFriends(ann, bob)
        assertEquals(request, ann.friendId("bob"))
    }

    @Test
    fun cancelRemovesLetter() = test { ann, bob, _ ->
        val request = ann.send("bob").sentRequests.single().id
        ann.cancel(request)
        assertNothing(ann, bob)
        assertStatus(GrpcStatusCode.NOT_FOUND) { ann.cancel(request) }
        assertNotEquals(request, ann.send("bob").sentRequests.single().id)
        assertEquals(1, bob.view().letters.size)
    }

    @Test
    fun cancelAfterAcceptance() = test { ann, bob, _ ->
        val request = ann.send("bob").sentRequests.single().id
        val letter = bob.view().letters.single().id
        bob.accept(letter)
        assertStatus(GrpcStatusCode.ALREADY_EXISTS) { ann.cancel(request) }
        // Bob never sent a request with this ID.
        assertStatus(GrpcStatusCode.NOT_FOUND) { bob.cancel(letter) }
        assertFriends(ann, bob)
        ann.remove(request)
        assertStatus(GrpcStatusCode.NOT_FOUND) { ann.cancel(request) }
    }

    @Test
    fun removalEndsBothSides() = test { ann, bob, _ ->
        befriend(ann, bob)
        val old = ann.friendId("bob")
        bob.removeFriend("ann")
        assertNothing(ann, bob)
        assertStatus(GrpcStatusCode.NOT_FOUND) { ann.remove(old) }
        befriend(bob, ann)
        assertFriends(ann, bob)
        assertNotEquals(old, ann.friendId("bob"))
        assertEquals(0, select("SELECT 1 FROM friendship WHERE state = 'ENDED' AND display_name IS NOT NULL") { it.getInt(1) }.size)
    }

    @Test
    fun entitiesOfOthersAreUnknown() = test { ann, bob, cat ->
        val request = ann.send("bob").sentRequests.single().id
        val letter = bob.view().letters.single().id
        val texts = listOf("wrong", Uuid.random().toString())
        val answers = (texts + request).map { assertStatus(GrpcStatusCode.NOT_FOUND) { cat.cancel(it) } } +
            assertStatus(GrpcStatusCode.NOT_FOUND) { bob.cancel(letter) }
        assertEquals(1, answers.toSet().size)
        assertEquals(1, (texts + letter).map { assertStatus(GrpcStatusCode.NOT_FOUND) { cat.accept(it) } }.toSet().size)
        assertEquals(1, (texts + letter).map { assertStatus(GrpcStatusCode.NOT_FOUND) { cat.decline(it) } }.toSet().size)
        assertStatus(GrpcStatusCode.NOT_FOUND) { ann.remove(request) }
        bob.accept(letter)
        assertStatus(GrpcStatusCode.NOT_FOUND) { cat.remove(request) }
        assertFriends(ann, bob)
        assertNothing(cat)
    }

    // Declined requests.

    @Test
    fun declineIsQuietUntilTheOldExpiry() = test { ann, bob, _ ->
        val before = ann.send("bob")
        val letter = bob.view().letters.single().id
        assertEquals(0, bob.decline(letter).letters.size)
        assertStatus(GrpcStatusCode.NOT_FOUND) { bob.accept(letter) }
        assertEquals(before, ann.view())

        clock.advance(10.days)
        ann.cancelTo("bob")
        ann.send("bob")
        assertNothing(bob)
        clock.advance(20.days)
        assertNothing(bob)
        assertEquals(listOf("bob"), ann.sent())
        ann.cancelTo("bob")
        ann.send("bob")
        assertEquals(1, bob.view().letters.size)
    }

    @Test
    fun changeOfMindAcceptsDeclinedRequest() = test { ann, bob, _ ->
        ann.send("bob")
        bob.declineFrom("ann")
        // The second request has another ID, and Bob still accepts it.
        ann.cancelTo("bob")
        ann.send("bob")
        bob.send("ann")
        assertFriends(ann, bob)
    }

    @Test
    fun changeOfMindAfterCancelSendsRequest() = test { ann, bob, _ ->
        ann.send("bob")
        bob.declineFrom("ann")
        ann.cancelTo("bob")
        assertEquals(1, bob.send("ann").sentRequests.size)
        ann.acceptFrom("bob")
        assertFriends(ann, bob)
    }

    // Expiry.

    @Test
    fun requestExpiresAfterThirtyDays() = test { ann, bob, _ ->
        val request = ann.send("bob").sentRequests.single().id
        val letter = bob.view().letters.single().id
        clock.advance(30.days - 1.seconds)
        assertEquals(1, bob.view().letters.size)
        clock.advance(1.seconds)
        assertNothing(ann, bob)
        assertStatus(GrpcStatusCode.NOT_FOUND) { bob.accept(letter) }
        assertStatus(GrpcStatusCode.NOT_FOUND) { bob.decline(letter) }
        assertStatus(GrpcStatusCode.NOT_FOUND) { ann.cancel(request) }
        // The expired rows are still in the table and don't block a new request.
        befriend(ann, bob)
        clock.advance(400.days)
        assertFriends(ann, bob)
    }

    @Test
    fun cleanupStoresEndsAndDeletesOldRows() = test { ann, bob, _ ->
        fun rows(table: String) = select("SELECT count(*) FROM $table") { it.getInt(1) }.single()
        ann.send("bob")
        ann.send("nobody")
        ann.invite()
        server.friends.cleanUp()
        assertEquals(listOf("ENDED", "RECEIVED", "SENT", "SENT"), select("SELECT state FROM friendship ORDER BY 1") { it.getString(1) })
        clock.advance(30.days)
        server.friends.cleanUp()
        // The marker of the request to nobody is 30 days old. The end of the others is now.
        assertEquals(List(3) { "ENDED" }, select("SELECT state FROM friendship") { it.getString(1) })
        assertEquals(0, rows("friend_invite"))
        befriend(ann, bob)
        clock.advance(30.days)
        server.friends.cleanUp()
        assertEquals(2, rows("friendship"))
        assertFriends(ann, bob)
    }

    @Test
    fun cleanupContinuesUntilNothingIsLeft() = test { ann, _, _ ->
        execute(
            """
            INSERT INTO friendship (id, friendship_id, account_id, friend_user_name, state, is_own_request, is_canceled,
                started_at, expires_at)
            SELECT gen_random_uuid(), gen_random_uuid(), '${ann.owner.id}', 'user' || n, 'SENT', true, false,
                timestamptz '${clock.now()}' - interval '30 days', timestamptz '${clock.now()}'
            FROM generate_series(1, 2500) n
            """,
        )
        fun states() = select("SELECT state, count(*) FROM friendship GROUP BY 1") { it.getString(1) to it.getInt(2) }
        server.friends.cleanUp()
        assertEquals(listOf("ENDED" to 2500), states())
        clock.advance(30.days)
        server.friends.cleanUp()
        assertEquals(emptyList(), states())
    }

    // P-046.

    /** Each reason gives the same answers to each later action of the sender. */
    @Test
    fun senderNeverLearnsWhyNothingHappens() = test { ann, bob, cat ->
        val full = person("full")
        repeat(FriendLimits.MAX_WAITING_REQUESTS) { person("sender$it").send("full") }
        person("dan")
        cat.block("ann")
        val requests = listOf("bob" to null, "cat" to null, "dan" to "a".repeat(26), "full" to null, "nobody" to null, "nobody2" to "b".repeat(26))
        suspend fun facts(view: Friends) = view.sentRequests.map { listOf(it.sentAt, it.expiresAt, it.presence.hasNewLock) }

        fun assertEqualFacts(facts: List<Any>) = assertEquals(1, facts.also { assertEquals(requests.size, it.size) }.toSet().size)
        for ((to, invite) in requests) ann.send(to, invite)
        bob.declineFrom("ann")
        assertEqualFacts(facts(ann.view()))
        assertEquals(FriendLimits.MAX_WAITING_REQUESTS, full.view().letters.size)

        clock.advance(1.days)
        val before = ann.view()
        for ((to) in requests) assertEquals(before, ann.send(to))
        for ((index, request) in before.sentRequests.withIndex()) {
            assertEquals(before.sentRequests.drop(index + 1), ann.cancel(request.id).sentRequests)
        }
        for ((to, invite) in requests) ann.send(to, invite)
        val again = ann.view()
        assertEqualFacts(facts(again))
        clock.advance(30.days - 1.seconds)
        assertEquals(again, ann.view())
        clock.advance(1.seconds)
        assertNothing(ann)
    }

    // The order of the errors.

    @Test
    fun checksValuesFirst() = federationTest(domain = "a.example") {
        val ann = person("ann")
        val wrong = listOf(
            "", "Bob", " bob ", "bob@", "bob@b", "bob@B.example", "bob@b.example:443", "bob@b@c.example", "ann", "ann@a.example",
        )
        for (address in wrong) assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { ann.send(address) }
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { friends.sendRequest(SendRequestRequest { accountId = ann.owner.id }) }
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { ann.send("bob", invite = "short") }
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) {
            friends.sendRequest(SendRequestRequest {
                accountId = ann.owner.id
                to = address("bob")
                invite = InviteTicket { code = "a".repeat(26); keyId = "short" }
            })
        }
        assertNothing(ann)
    }

    /** Each step adds a fact that comes earlier in the list of `SendRequest`. The new fact then decides. */
    @Test
    fun ordersTheErrorsOfTheSender() = federationTest(domain = "a.example", mode = FederationMode.OPEN) {
        val ann = person("ann")
        repeat(FriendLimits.MAX_REQUESTS_PER_DAY) { ann.send("user$it") }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { ann.send("kim@b.example") }
        // An own sent request comes before the limit.
        assertEquals(20, ann.send("user1").sentRequests.size)

        settings.setAccountFederation(SetAccountFederationRequest { accountId = ann.owner.id; enabled = false })
        assertStatus(GrpcStatusCode.PERMISSION_DENIED) { ann.send("kim@b.example") }
        ann.blockDomain("b.example")
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { ann.send("kim@b.example") }
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { ann.send("kim@sub.b.example") }
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { ann.send("Kim@b.example") }
    }

    @Test
    fun rulesApplyBeforeAnExistingRequest() = federationTest(domain = "a.example") {
        val ann = person("ann")
        assertEquals(listOf("kim@b.example"), ann.send("kim@b.example").sentRequests.map { it.address.text })
        settings.setAccountFederation(SetAccountFederationRequest { accountId = ann.owner.id; enabled = false })
        assertStatus(GrpcStatusCode.PERMISSION_DENIED) { ann.send("kim@b.example") }
        assertFalse(ann.view().otherInstancesAllowed)
        assertEquals(1, ann.view().sentRequests.size)
        // Friends on this instance still work.
        val bob = person("bob")
        befriend(ann, bob)
        assertEquals("bob@a.example", ann.view().friends.single().address.text)
    }

    @Test
    fun acceptChecksTheLetterBeforeTheLimit() = test { ann, bob, cat ->
        val code = ann.invite()
        bob.send("ann", code)
        val used = ann.view().letters.single().id
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { ann.accept(used) }
        cat.send("ann")
        fillFriends(ann)
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { ann.accept(used) }
        val letter = ann.view().letters.last().id
        // The letter has no lock, so no key can be the right one.
        assertStatus(GrpcStatusCode.ABORTED) { ann.accept(letter, keyId = "a".repeat(26)) }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { ann.accept(letter) }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { ann.send("cat") }
        assertEquals(1, cat.view().sentRequests.size)
    }

    // The limits.

    /** Stores sent requests until the account has 500 friends and sent requests. */
    private suspend fun TestFederation.fillFriends(person: Person) {
        val count = FriendLimits.MAX_FRIENDS - person.view().let { it.friends.size + it.sentRequests.size }
        execute(
            """
            INSERT INTO friendship (id, friendship_id, account_id, friend_user_name, state, is_own_request, is_canceled,
                started_at, expires_at)
            SELECT gen_random_uuid(), gen_random_uuid(), '${person.owner.id}', 'filler' || n, 'SENT', true, false,
                timestamptz '${clock.now()}' - interval '2 days', timestamptz '${clock.now()}' + interval '20 days'
            FROM generate_series(1, $count) n
            """,
        )
    }

    @Test
    fun limitsRequestsOfOneDay() = test { ann, _, cat ->
        repeat(FriendLimits.MAX_REQUESTS_PER_DAY) {
            ann.send("user$it")
            ann.cancelTo("user$it")
        }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { ann.send("bob") }
        cat.send("ann")
        ann.send("cat")
        assertFriends(ann, cat)
        clock.advance(24.hours)
        ann.send("bob")
    }

    @Test
    fun limitsFriendsAndSentRequests() = test { ann, bob, cat ->
        ann.send("bob")
        fillFriends(ann)
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { ann.send("cat") }
        // The requests of others still arrive, and the own request has its place already.
        cat.send("ann")
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { ann.acceptFrom("cat") }
        bob.acceptFrom("ann")
        assertEquals("bob", ann.view().friends.single().address.text)
        ann.cancelTo("filler1")
        ann.acceptFrom("cat")
        assertEquals(2, ann.view().friends.size)
    }

    // Blocks.

    @Test
    fun blockEndsFriendshipWithoutReason() = test { ann, bob, _ ->
        befriend(ann, bob)
        val view = bob.block("ann")
        assertEquals("ann", (view.blocks.single().target.kind as BlockTarget.Kind.Address).value.text)
        assertNothing(ann, bob)
        assertEquals(0, ann.view().blocks.size)
        ann.send("bob")
        assertNothing(bob)
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { bob.send("ann") }
        bob.unblockAll()
        // No request returns.
        assertNothing(bob)
        assertEquals(listOf("bob"), ann.sent())
    }

    @Test
    fun blockOfWaitingAndDeclinedRequestIsQuiet() = test { ann, bob, cat ->
        val annBefore = ann.send("bob")
        val catBefore = cat.send("bob")
        bob.declineFrom("cat")
        bob.block("ann")
        bob.block("cat")
        assertNothing(bob)
        assertEquals(annBefore, ann.view())
        assertEquals(catBefore, cat.view())
        ann.cancelTo("bob")
        assertNothing(ann, bob)
    }

    @Test
    fun blockCancelsOwnRequestAndRemovesLetters() = test { ann, bob, cat ->
        ann.send("bob")
        ann.block("bob")
        assertNothing(ann, bob)
        cat.send("ann", ann.invite())
        assertEquals(LetterKind.INVITE_USED, ann.view().letters.single().kind)
        ann.block("cat")
        assertNothing(ann, cat)
    }

    @Test
    fun blocksHaveValuesAndLimits() = federationTest(domain = "a.example") {
        val ann = person("ann")
        ann.send("kim@b.example")
        ann.send("lee@sub.b.example")
        ann.send("zoe@c.example")
        ann.send("bob")
        val targets = listOf("nobody", "zoe@c.example")
        repeat(2) { targets.forEach { ann.block(it) } }
        repeat(2) { ann.blockDomain("b.example") }
        // The own domain and no domain are the same address.
        ann.block("nobody@a.example")
        val view = ann.view()
        assertEquals(listOf("nobody@a.example", "zoe@c.example"), view.blocks.take(2).map { (it.target.kind as BlockTarget.Kind.Address).value.text })
        assertEquals("b.example", (view.blocks.single { it.target.kind is BlockTarget.Kind.Domain }.target.kind as BlockTarget.Kind.Domain).value)
        assertEquals(listOf("bob@a.example"), ann.sent())

        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { ann.block("ann") }
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { ann.block("B") }
        for (domain in listOf("a.example", "c", "C.example", " c.example")) {
            assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { ann.blockDomain(domain) }
        }
        assertStatus(GrpcStatusCode.NOT_FOUND) { ann.unblock("wrong") }
        assertStatus(GrpcStatusCode.NOT_FOUND) { person("bob").unblock(view.blocks.first().id) }

        execute("INSERT INTO user_block (id, account_id, user_name) SELECT gen_random_uuid(), '${ann.owner.id}', 'filler' || n FROM generate_series(4, 1000) n")
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { ann.block("bob") }
        assertEquals(1000, ann.block("nobody").blocks.size)
    }

    // Invites.

    @Test
    fun inviteMakesFriendshipAtOnce() = test { ann, bob, cat ->
        val invite = ann.createInvite()
        assertEquals("ann", invite.maker.text)
        assertEquals((clock.now() + 7.days).epochSeconds, invite.expiresAt.seconds)
        assertFalse(invite.ticket.presence.hasKeyId)
        assertTrue(Regex("[a-z2-7]{26}").matches(invite.ticket.code))

        val code = invite.ticket.code
        assertEquals("ann", bob.send("ann", code).friends.single().address.text)
        assertFriends(ann, bob)
        // One time only.
        assertEquals(listOf("ann"), cat.send("ann", code).sentRequests.map { it.address.text })
        val letters = ann.view().letters
        assertEquals(listOf(LetterKind.INVITE_USED to "bob", LetterKind.FRIEND_REQUEST to "cat"), letters.map { it.kind to it.address.text })
        assertEquals(1, ann.decline(letters.first().id).letters.size)
        assertFriends(ann, bob)
    }

    /** Each way to end a friendship. Otherwise a letter that stays, or not, shows which way it was. */
    @Test
    fun letterAboutAnInviteGoesWithTheFriendship() = test { ann, bob, cat ->
        val ends = listOf<suspend () -> Unit>(
            { ann.removeFriend("bob") }, { bob.removeFriend("ann") }, { bob.block("ann") }, { ann.block("bob") },
        )
        cat.send("ann", ann.invite())
        for ((index, end) in ends.withIndex()) {
            bob.send("ann", ann.invite())
            assertEquals(listOf("cat", "bob"), ann.view().letters.map { it.address.text }, "$index")
            end()
            // The letter about another friend stays.
            assertEquals(listOf("cat"), ann.view().letters.map { it.address.text }, "$index")
            assertEquals(1, select("SELECT 1 FROM letter") { 1 }.size, "$index")
            for (person in listOf(ann, bob)) person.unblockAll()
        }
    }

    @Test
    fun cleanupRemovesALetterWithoutAFriend() = test { ann, bob, cat ->
        bob.send("ann", ann.invite())
        cat.send("ann", ann.invite())
        server.friends.cleanUp()
        assertEquals(listOf("bob", "cat"), ann.view().letters.map { it.address.text })
        // As an older release left it.
        execute("UPDATE friendship SET state = 'ENDED', display_name = NULL, ended_at = '${clock.now()}' WHERE friend_user_name = 'bob'")
        server.friends.cleanUp()
        assertEquals(listOf("cat"), ann.view().letters.map { it.address.text })
    }

    @Test
    fun inviteBelongsToItsMakerAndExpires() = test { ann, bob, cat ->
        val code = ann.invite()
        assertEquals(1, cat.send("bob", code).sentRequests.size)
        clock.advance(7.days - 1.seconds)
        assertEquals(1, bob.send("ann", code).friends.size)
        val late = ann.invite()
        clock.advance(7.days)
        assertEquals(1, cat.send("ann", late).sentRequests.map { it.address.text }.count { it == "ann" })
        assertEquals(0, select("SELECT 1 FROM friend_invite WHERE encode(key, 'escape') LIKE '%$late%'") { 1 }.size)
    }

    @Test
    fun inviteWinsOverWaitingAndDeclinedRequest() = test { ann, bob, cat ->
        bob.send("ann")
        val letter = ann.view().letters.single().id
        bob.send("ann", ann.invite())
        assertEquals(letter, ann.friendId("bob"))
        assertEquals(LetterKind.INVITE_USED, ann.view().letters.single().kind)
        cat.send("ann")
        ann.declineFrom("cat")
        assertEquals(1, cat.send("ann", ann.invite()).friends.size)
        assertEquals(2, ann.view().friends.size)
    }

    @Test
    fun inviteToWaitingMakerKeepsItsRequestId() = test { ann, bob, _ ->
        bob.block("ann")
        val request = ann.send("bob").sentRequests.single().id
        bob.unblockAll()
        bob.send("ann", ann.invite())
        assertFriends(ann, bob)
        assertEquals(request, ann.friendId("bob"))
    }

    @Test
    fun inviteStaysOpenWhenARequestOfTheMakerWaits() = test { ann, bob, cat ->
        val code = ann.invite()
        ann.send("bob")
        bob.send("ann", code)
        assertFriends(ann, bob)
        assertEquals(0, ann.view().letters.size)
        assertEquals(1, cat.send("ann", code).friends.size)
    }

    @Test
    fun blockWinsOverInvite() = test { ann, bob, cat ->
        val code = ann.invite()
        ann.block("bob")
        assertEquals(1, bob.send("ann", code).sentRequests.size)
        assertNothing(ann)
        assertEquals(1, cat.send("ann", code).friends.size)
    }

    @Test
    fun inviteOfFullMakerMakesNormalRequest() = test { ann, bob, cat ->
        fillFriends(ann)
        val code = ann.invite()
        val view = bob.send("ann", code)
        assertEquals(1 to 0, view.sentRequests.size to view.friends.size)
        assertEquals(LetterKind.FRIEND_REQUEST, ann.view().letters.single().kind)
        ann.cancelTo("filler1")
        assertEquals(1, cat.send("ann", code).friends.size)
    }

    @Test
    fun inviteNeedsNoPlaceInTheWaitingList() = test { ann, bob, _ ->
        repeat(FriendLimits.MAX_WAITING_REQUESTS) { person("sender$it").send("ann") }
        assertEquals(1, bob.send("ann", ann.invite()).friends.size)
    }

    @Test
    fun limitsOpenInvites() = test { ann, bob, _ ->
        repeat(FriendLimits.MAX_OPEN_INVITES) { ann.invite() }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { ann.invite() }
        bob.invite()
        clock.advance(7.days)
        ann.invite()
    }

    // Other instances.

    @Test
    fun requestToOtherInstanceWaits() = federationTest(domain = "a.example") {
        val ann = person("ann")
        val sent = ann.send("kim@b.example", invite = "a".repeat(26), keyId = "b".repeat(26)).sentRequests.single()
        assertEquals("kim@b.example", sent.address.text)
        assertStatus(GrpcStatusCode.ABORTED) {
            friends.confirmNewLock(ConfirmNewLockRequest { accountId = ann.owner.id; id = sent.id; confirmedKeyId = "x" })
        }
        clock.advance(30.days - 1.seconds)
        assertEquals(sent, ann.view().sentRequests.single())
        ann.cancel(sent.id)
        assertNothing(ann)
    }

    @Test
    fun instanceWithoutDomainHasNoContact() = test { ann, _, _ ->
        ann.block("kim@b.example")
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { ann.send("kim@b.example") }
        assertStatus(GrpcStatusCode.PERMISSION_DENIED) { ann.send("lee@b.example") }
    }

    @Test
    fun friendOnThisInstanceHasNoLock() = test { ann, bob, _ ->
        suspend fun confirm(id: String) =
            friends.confirmNewLock(ConfirmNewLockRequest { accountId = ann.owner.id; this.id = id; confirmedKeyId = "x" })
        befriend(ann, bob)
        assertStatus(GrpcStatusCode.ABORTED) { confirm(ann.friendId("bob")) }
        assertStatus(GrpcStatusCode.NOT_FOUND) { confirm("wrong") }
        assertStatus(GrpcStatusCode.NOT_FOUND) { confirm(bob.friendId("ann")) }
    }

    // Calls at the same time.

    @Test
    fun handlesOppositeCallsAtTheSameTime() = test { ann, bob, _ ->
        suspend fun race(vararg calls: suspend () -> Unit) = coroutineScope {
            calls.map { call ->
                async {
                    try {
                        call()
                        null
                    } catch (e: GrpcStatusException) {
                        e.status.statusCode
                    }
                }
            }.awaitAll()
        }
        repeat(15) {
            assertEquals(listOf(null, null), race({ ann.send("bob") }, { bob.send("ann") }))
            assertFriends(ann, bob)
            val (first, second) = ann.friendId("bob") to bob.friendId("ann")
            val ends = race({ ann.remove(first) }, { bob.remove(second) })
            assertTrue(ends.all { it == null || it == GrpcStatusCode.NOT_FOUND } && null in ends, "$ends")
            assertNothing(ann, bob)
            clock.advance(2.days)
        }

        val request = ann.send("bob").sentRequests.single().id
        val letter = bob.view().letters.single().id
        val (cancel, accept) = race({ ann.cancel(request) }, { bob.accept(letter) })
        when (cancel) {
            null -> assertEquals(GrpcStatusCode.NOT_FOUND, accept)
            else -> assertEquals(GrpcStatusCode.ALREADY_EXISTS to null, cancel to accept)
        }
    }

    @Test
    fun oneInviteMakesOneFriendship() = test { ann, _, _ ->
        val code = ann.invite()
        val people = List(8) { person("user$it") }
        val views = coroutineScope { people.map { async { it.send("ann", code) } }.awaitAll() }
        assertEquals(1, views.count { it.friends.isNotEmpty() })
        assertEquals(1, ann.view().friends.size)
    }
}
