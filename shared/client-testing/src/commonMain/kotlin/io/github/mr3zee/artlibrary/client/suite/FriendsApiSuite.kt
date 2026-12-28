package io.github.mr3zee.artlibrary.client.suite

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.Friend
import io.github.mr3zee.artlibrary.api.friends.FriendCondition
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.api.friends.InviteState
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.Letter
import io.github.mr3zee.artlibrary.api.friends.LetterKind
import io.github.mr3zee.artlibrary.api.friends.OwnInvite
import io.github.mr3zee.artlibrary.api.friends.SentRequest
import io.github.mr3zee.artlibrary.api.friends.SentRequestState
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.domain.InviteLink
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

/** Several accounts on one instance. The first account is the administrator. */
abstract class FriendsSuite : GatewaySuite() {
    protected val gateway: GatewayApi by lazy { newGateway() }

    /** The account of the session. Each sign-in of the real services hashes a password, so it happens only for a change. */
    private var current: String? = null

    protected suspend fun register(vararg userNames: String) {
        for (name in userNames) {
            gateway.auth.register(RegisterRequest(name, PASSWORD, name.uppercase()))
            gateway.wings.openWing(Wing.BOOKS)
        }
        current = userNames.last()
    }

    /** Runs [action] in the session of the account. */
    protected suspend fun <T> person(userName: String, action: suspend GatewayApi.() -> T): T {
        if (current != userName) gateway.auth.login(LoginRequest(userName, PASSWORD))
        current = userName
        return gateway.action()
    }

    protected suspend fun friendsOf(userName: String): Friends = person(userName) { friends.getFriends() }
    protected suspend fun friend(userName: String, address: String): Friend =
        friendsOf(userName).friends.single { it.address == address }

    protected suspend fun send(from: String, to: String, invite: InviteTicket? = null): Friends =
        person(from) { friends.sendRequest(to, invite) }

    protected suspend fun letter(userName: String): Letter = friendsOf(userName).letters.single()
    protected suspend fun accept(userName: String): Friends =
        letter(userName).let { person(userName) { friends.acceptLetter(it.id) } }

    protected suspend fun decline(userName: String): Friends =
        letter(userName).let { person(userName) { friends.declineLetter(it.id) } }

    protected suspend fun befriend(first: String, second: String) {
        send(first, second)
        accept(second)
    }

    private companion object {
        const val PASSWORD = "correct horse"
    }
}

/**
 * The friendships of accounts on one instance: the states, the rule that a sender learns nothing (P-046), the blocks, and
 * the invite links. "Messages and states" in `docs/federation.md` has the table.
 */
abstract class FriendsApiSuite : FriendsSuite() {
    private fun test(block: suspend () -> Unit) = run {
        register("ann", "bob", "cat")
        block()
    }

    private suspend fun invite(userName: String): InviteTicket {
        val link = person(userName) { friends.createInvite() }.link
        val invite = assertIs<Validation.Valid<InviteLink>>(InviteLink.parse(link, ownDomain = null), link).value
        assertEquals(friendsOf(userName).ownAddress, invite.address.toString())
        return InviteTicket(invite.code, invite.keyId)
    }

    private suspend fun assertNothing(vararg userNames: String) {
        for (name in userNames) {
            val state = friendsOf(name)
            assertEquals(0, state.friends.size + state.sentRequests.size + state.letters.size, name)
        }
    }

    private suspend fun assertFriends(first: String, second: String) {
        for ((own, other) in listOf(first to second, second to first)) {
            val state = friendsOf(own)
            assertEquals(listOf(other), state.friends.map { it.address })
            assertEquals(FriendCondition.OPEN, state.friends.single().condition)
            assertEquals(other.uppercase(), state.friends.single().displayName)
            assertEquals(emptyList(), state.sentRequests)
        }
    }

    // The states.

    @Test
    fun startsEmpty() = test {
        assertEquals(Friends(ownAddress = "ann", otherInstancesAllowed = false), friendsOf("ann"))
        person("ann") { auth.logout() }
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { gateway.friends.getFriends() }
    }

    @Test
    fun requestBecomesLetterAndFriendship() = test {
        val sent = send("ann", " bob ").sentRequests.single()
        assertEquals(SentRequest(sent.id, "bob", clock.now(), clock.now() + 30.days, state = SentRequestState.SENT), sent)

        val letter = letter("bob")
        assertEquals(Letter(letter.id, LetterKind.FRIEND_REQUEST, "ann", "ANN", clock.now()), letter)
        assertEquals(emptyList(), friendsOf("bob").friends)

        assertEquals(emptyList(), accept("bob").letters)
        assertFriends("ann", "bob")
        assertNothing("cat")
        assertError(409, ApiErrorCode.ALREADY_FRIENDS) { send("ann", "bob") }
        assertError(404, ApiErrorCode.NOT_FOUND) { person("bob") { friends.acceptLetter(letter.id) } }
    }

    @Test
    fun secondRequestChangesNothing() = test {
        val first = send("ann", "bob")
        clock.advance(1.days)
        assertEquals(first, send("ann", "bob"))
        assertEquals(1, friendsOf("bob").letters.size)
    }

    @Test
    fun crossingRequestsBecomeFriendship() = test {
        send("ann", "bob")
        send("bob", "ann")
        assertFriends("ann", "bob")
        assertEquals(0, friendsOf("ann").letters.size + friendsOf("bob").letters.size)
    }

    @Test
    fun cancelRemovesLetter() = test {
        val request = send("ann", "bob").sentRequests.single()
        assertEquals(emptyList(), person("ann") { friends.cancelRequest(request.id) }.sentRequests)
        assertNothing("ann", "bob")

        assertNotEquals(request.id, send("ann", "bob").sentRequests.single().id)
        assertEquals(1, friendsOf("bob").letters.size)
    }

    @Test
    fun cancelAfterAcceptanceKeepsFriendship() = test {
        val request = send("ann", "bob").sentRequests.single()
        accept("bob")
        assertError(409, ApiErrorCode.ALREADY_FRIENDS) { person("ann") { friends.cancelRequest(request.id) } }
        assertFriends("ann", "bob")
    }

    /** The ID of a letter stays as the ID of the friend, but it was never a sent request. */
    @Test
    fun cancelNeedsOwnRequest() = test {
        befriend("ann", "bob")
        val friend = friend("bob", "ann").id
        assertError(404, ApiErrorCode.NOT_FOUND) { person("bob") { friends.cancelRequest(friend) } }
        assertFriends("ann", "bob")
    }

    @Test
    fun requestExpiresAfterThirtyDays() = test {
        send("ann", "bob")
        clock.advance(30.days - 1.seconds)
        assertEquals(1, friendsOf("ann").sentRequests.size)
        assertEquals(1, friendsOf("bob").letters.size)
        clock.advance(1.seconds)
        assertNothing("ann", "bob")
    }

    @Test
    fun friendshipHasNoExpiry() = test {
        befriend("ann", "bob")
        clock.advance(400.days)
        assertFriends("ann", "bob")
    }

    @Test
    fun removalEndsBothSides() = test {
        befriend("ann", "bob")
        val old = friend("ann", "bob").id
        person("ann") { friends.removeFriend(old) }
        assertNothing("ann", "bob")
        assertError(404, ApiErrorCode.NOT_FOUND) { person("ann") { friends.removeFriend(old) } }

        befriend("bob", "ann")
        assertFriends("ann", "bob")
        assertNotEquals(old, friend("ann", "bob").id)
    }

    @Test
    fun entitiesOfOthersAreUnknown() = test {
        val request = send("ann", "bob").sentRequests.single().id
        val letter = letter("bob").id
        assertError(404, ApiErrorCode.NOT_FOUND) { person("cat") { friends.cancelRequest(request) } }
        assertError(404, ApiErrorCode.NOT_FOUND) { person("cat") { friends.acceptLetter(letter) } }
        assertError(404, ApiErrorCode.NOT_FOUND) { person("cat") { friends.declineLetter(letter) } }
        assertError(404, ApiErrorCode.NOT_FOUND) { person("ann") { friends.removeFriend(request) } }
        assertError(404, ApiErrorCode.NOT_FOUND) { person("ann") { friends.acceptLetter("wrong") } }

        accept("bob")
        val friend = friend("ann", "bob").id
        assertError(404, ApiErrorCode.NOT_FOUND) { person("cat") { friends.removeFriend(friend) } }
        assertFriends("ann", "bob")
    }

    /** P-010. */
    @Test
    fun friendsOfFriendAreInvisible() = test {
        befriend("ann", "bob")
        befriend("bob", "cat")
        assertEquals(listOf("bob"), friendsOf("ann").friends.map { it.address })
        assertEquals(listOf("bob"), friendsOf("cat").friends.map { it.address })
    }

    // Declined requests.

    @Test
    fun declineIsQuiet() = test {
        val before = send("ann", "bob")
        assertEquals(emptyList(), decline("bob").letters)
        assertEquals(before, friendsOf("ann"))

        // A new request makes no letter until the declined one expires.
        clock.advance(10.days)
        person("ann") { friends.cancelRequest(before.sentRequests.single().id) }
        assertEquals(1, send("ann", "bob").sentRequests.size)
        assertNothing("bob")

        clock.advance(20.days)
        assertNothing("bob")
        person("ann") { friends.cancelRequest(friends.getFriends().sentRequests.single().id) }
        send("ann", "bob")
        assertEquals(1, friendsOf("bob").letters.size)
    }

    @Test
    fun changeOfMindAcceptsDeclinedRequest() = test {
        send("ann", "bob")
        decline("bob")
        send("bob", "ann")
        assertFriends("ann", "bob")
    }

    @Test
    fun changeOfMindAfterCancelSendsRequest() = test {
        val request = send("ann", "bob").sentRequests.single()
        decline("bob")
        person("ann") { friends.cancelRequest(request.id) }
        assertEquals(1, send("bob", "ann").sentRequests.size)
        assertEquals("bob", letter("ann").address)
    }

    // P-046.

    /**
     * The sender gets equal answers, now and later, for each reason that a request has no success. The suite can't measure the
     * time of an answer.
     */
    @Test
    fun senderNeverLearnsWhyNothingHappens() = run {
        register("ann", "bob", "cat", "dan", "eve")
        val senders = (1..FriendLimits.MAX_WAITING_REQUESTS).map { "sender$it" }
        for ((index, sender) in senders.withIndex()) {
            // The real services limit the sign-ups of one minute.
            if (index % 50 == 0) clock.advance(1.minutes)
            register(sender)
            send(sender, "eve")
        }
        person("cat") { friends.addBlock(BlockTarget.Address("ann")) }
        val wrongCode = InviteTicket("a".repeat(26))
        val requests = listOf(
            "bob" to null, "cat" to null, "dan" to wrongCode, "eve" to null, "nobody" to null, "nobody2" to wrongCode,
        )
        for ((to, invite) in requests) send("ann", to, invite)
        decline("bob")
        assertEquals(senders.size, friendsOf("eve").letters.size)

        suspend fun facts() = friendsOf("ann").also { assertEquals(0, it.friends.size + it.letters.size) }
            .sentRequests.map { it.copy(id = "", address = "") }

        val sent = SentRequest("", "", clock.now(), clock.now() + 30.days, state = SentRequestState.SENT)
        assertEquals(requests.map { sent }, facts())
        clock.advance(1.days)
        // A second request, a cancel, and a new request have equal answers too.
        val before = friendsOf("ann")
        for ((to) in requests) assertEquals(before, send("ann", to))
        for ((index, request) in before.sentRequests.withIndex()) {
            val state = person("ann") { friends.cancelRequest(request.id) }
            assertEquals(before.copy(sentRequests = before.sentRequests.drop(index + 1)), state)
        }
        for ((to, invite) in requests) send("ann", to, invite)
        val again = sent.copy(sentAt = clock.now(), expiresAt = clock.now() + 30.days)
        assertEquals(requests.map { again }, facts())
        assertEquals(senders.size, friendsOf("eve").letters.size)

        clock.advance(28.days)
        person("dan") { friends.addBlock(BlockTarget.Address("ann")) }
        assertEquals(requests.map { again }, facts())
        clock.advance(2.days)
        assertNothing("ann")
    }

    @Test
    fun rejectsOnlyWhatTheSenderKnows() = test {
        val wrong = listOf("", "Bob", "b o b", "@bob", "bob@", "bob@b", "bob@B.example", "bob@b.example:443", "bob@b@c.example", "ann")
        for (address in wrong) assertError(400, ApiErrorCode.INVALID_ADDRESS) { send("ann", address) }
        assertError(400, ApiErrorCode.BAD_REQUEST) { send("ann", "bob", InviteTicket("short")) }
        // This instance has no domain, so it has no contact with others.
        assertError(403, ApiErrorCode.FEDERATION_NOT_ALLOWED) { send("ann", "kim@b.example") }
        assertNothing("ann", "bob")
    }

    @Test
    fun limitsRequestsOfOneDay() = test {
        for (number in 1..FriendLimits.MAX_REQUESTS_PER_DAY) send("ann", "user$number")
        val limit = ApiErrorValues(max = FriendLimits.MAX_REQUESTS_PER_DAY)
        assertError(429, ApiErrorCode.TOO_MANY_REQUESTS, ApiErrorReason.REQUESTS_OF_THE_DAY, limit) { send("ann", "bob") }
        // The acceptance of a request isn't a new request.
        send("cat", "ann")
        send("ann", "cat")
        assertEquals(listOf("cat"), friendsOf("ann").friends.map { it.address })
        clock.advance(24.hours)
        send("ann", "bob")
    }

    // Blocks.

    @Test
    fun blockEndsFriendshipWithoutReason() = test {
        befriend("ann", "bob")
        val state = person("bob") { friends.addBlock(BlockTarget.Address("ann")) }
        assertEquals(listOf(BlockTarget.Address("ann")), state.blocks.map { it.target })
        assertNothing("ann", "bob")
        assertEquals(emptyList(), friendsOf("ann").blocks)

        send("ann", "bob")
        assertNothing("bob")
        assertError(409, ApiErrorCode.ADDRESS_BLOCKED) { send("bob", "ann") }
    }

    @Test
    fun ownBlockComesBeforeTheRulesOfTheAdministrator() = test {
        // The instance has no domain, so the administrator doesn't allow the contact either.
        person("ann") { friends.addBlock(BlockTarget.Address("kim@b.example")) }
        assertError(409, ApiErrorCode.ADDRESS_BLOCKED) { send("ann", "kim@b.example") }
        assertError(403, ApiErrorCode.FEDERATION_NOT_ALLOWED) { send("ann", "lee@b.example") }
    }

    @Test
    fun blockOfWaitingRequestIsQuiet() = test {
        val before = send("ann", "bob")
        person("bob") { friends.addBlock(BlockTarget.Address("ann")) }
        assertNothing("bob")
        assertEquals(before, friendsOf("ann"))
    }

    @Test
    fun blockCancelsOwnRequest() = test {
        send("ann", "bob")
        person("ann") { friends.addBlock(BlockTarget.Address("bob")) }
        assertNothing("ann", "bob")
    }

    @Test
    fun unblockRestoresNothing() = test {
        befriend("ann", "bob")
        val block = person("bob") { friends.addBlock(BlockTarget.Address("ann")) }.blocks.single()
        assertError(404, ApiErrorCode.NOT_FOUND) { person("ann") { friends.removeBlock(block.id) } }
        assertEquals(emptyList(), person("bob") { friends.removeBlock(block.id) }.blocks)
        assertError(404, ApiErrorCode.NOT_FOUND) { person("bob") { friends.removeBlock(block.id) } }
        assertNothing("ann", "bob")
        befriend("ann", "bob")
        assertFriends("ann", "bob")
    }

    @Test
    fun blocksUnknownAddressAndDomain() = test {
        // The answer doesn't tell if the user exists.
        val targets = listOf(
            BlockTarget.Address("nobody"), BlockTarget.Address("kim@b.example"), BlockTarget.Domain("c.example"),
        )
        for (target in targets + targets) person("ann") { friends.addBlock(target) }
        assertEquals(targets, friendsOf("ann").blocks.map { it.target })
        for (target in listOf(BlockTarget.Address("ann"), BlockTarget.Address("B"), BlockTarget.Domain("c"))) {
            assertError(400, ApiErrorCode.INVALID_ADDRESS) { person("ann") { friends.addBlock(target) } }
        }
    }

    // Invite links.

    @Test
    fun inviteMakesFriendshipAtOnce() = test {
        val state = send("bob", "ann", invite("ann"))
        assertEquals(listOf("ann"), state.friends.map { it.address })
        assertFriends("ann", "bob")

        val letter = letter("ann")
        assertEquals(LetterKind.INVITE_USED to "bob", letter.kind to letter.address)
        assertError(409, ApiErrorCode.CONFLICT, ApiErrorReason.LETTER_IS_NO_REQUEST) { person("ann") { friends.acceptLetter(letter.id) } }
        assertEquals(emptyList(), person("ann") { friends.declineLetter(letter.id) }.letters)
        assertFriends("ann", "bob")
    }

    @Test
    fun letterAboutAnInviteGoesWithTheFriendship() = test {
        for ((remover, friend) in listOf("ann" to "bob", "bob" to "ann")) {
            send("bob", "ann", invite("ann"))
            assertEquals(LetterKind.INVITE_USED, letter("ann").kind)
            person(remover) { friends.removeFriend(friend(remover, friend).id) }
            assertEquals(emptyList(), friendsOf("ann").letters)
        }
    }

    @Test
    fun inviteWorksOneTime() = test {
        val invite = invite("ann")
        send("bob", "ann", invite)
        assertEquals(listOf("ann"), send("cat", "ann", invite).sentRequests.map { it.address })
        assertEquals(listOf(LetterKind.INVITE_USED, LetterKind.FRIEND_REQUEST), friendsOf("ann").letters.map { it.kind })
    }

    @Test
    fun inviteExpiresAfterSevenDays() = test {
        val expiresAt = person("ann") { friends.createInvite() }.expiresAt
        assertEquals(clock.now() + 7.days, expiresAt)
        val late = invite("ann")
        val inTime = invite("ann")
        clock.advance(7.days - 1.seconds)
        assertEquals(1, send("bob", "ann", inTime).friends.size)
        clock.advance(1.seconds)
        assertEquals(1, send("cat", "ann", late).sentRequests.size)
    }

    @Test
    fun inviteWorksOnlyForItsMaker() = test {
        val invite = invite("ann")
        assertEquals(1, send("cat", "bob", invite).sentRequests.size)
        assertEquals(LetterKind.FRIEND_REQUEST, letter("bob").kind)
        // The wrong use doesn't use the code.
        assertEquals(1, send("bob", "ann", invite).friends.size)
        assertError(400, ApiErrorCode.INVALID_ADDRESS, ApiErrorReason.OWN_ADDRESS) { send("ann", "ann", invite("ann")) }
    }

    @Test
    fun inviteReplacesRequest() = test {
        send("bob", "ann")
        decline("ann")
        assertEquals(1, send("bob", "ann", invite("ann")).friends.size)
        assertFriends("ann", "bob")
    }

    /** The maker used the own request before the other user used the invite. */
    @Test
    fun acceptedRequestKeepsItsId() = test {
        // Bob never got the request, because he blocked Ann at that time.
        val block = person("bob") { friends.addBlock(BlockTarget.Address("ann")) }.blocks.single()
        val request = send("ann", "bob").sentRequests.single().id
        person("bob") { friends.removeBlock(block.id) }
        send("bob", "ann", invite("ann"))
        assertFriends("ann", "bob")
        assertEquals(request, friend("ann", "bob").id)
        assertError(409, ApiErrorCode.ALREADY_FRIENDS) { person("ann") { friends.cancelRequest(request) } }

        val waiting = send("cat", "bob")
        val letter = friendsOf("bob").letters.single()
        person("bob") { friends.acceptLetter(letter.id) }
        assertEquals(letter.id, friend("bob", "cat").id)
        assertEquals(waiting.sentRequests.single().id, friend("cat", "bob").id)
    }

    @Test
    fun inviteOfFullMakerMakesNormalRequest() = test {
        for (number in 1..FriendLimits.MAX_FRIENDS) {
            send("ann", "user$number")
            if (number % FriendLimits.MAX_REQUESTS_PER_DAY == 0) clock.advance(24.hours)
        }
        val invite = invite("ann")
        assertEquals(1, send("bob", "ann", invite).sentRequests.size)
        val letter = letter("ann")
        assertEquals(LetterKind.FRIEND_REQUEST, letter.kind)
        val limit = ApiErrorValues(max = FriendLimits.MAX_FRIENDS)
        assertError(429, ApiErrorCode.TOO_MANY_REQUESTS, ApiErrorReason.FRIENDS_FULL, limit) { person("ann") { friends.acceptLetter(letter.id) } }

        // The code is still open.
        val first = friendsOf("ann").sentRequests.first().id
        person("ann") { friends.cancelRequest(first) }
        assertEquals(1, send("cat", "ann", invite).friends.size)
    }

    @Test
    fun blockWinsOverInvite() = test {
        val invite = invite("ann")
        person("ann") { friends.addBlock(BlockTarget.Address("bob")) }
        assertEquals(1, send("bob", "ann", invite).sentRequests.size)
        assertNothing("ann")
        assertEquals(1, send("cat", "ann", invite).friends.size)
    }

    @Test
    fun limitsOpenInvites() = test {
        repeat(FriendLimits.MAX_OPEN_INVITES) { invite("ann") }
        val limit = ApiErrorValues(max = FriendLimits.MAX_OPEN_INVITES)
        assertError(429, ApiErrorCode.TOO_MANY_REQUESTS, ApiErrorReason.INVITES_FULL, limit) { person("ann") { friends.createInvite() } }
        person("bob") { friends.createInvite() }
        clock.advance(7.days)
        person("ann") { friends.createInvite() }
    }

    @Test
    fun listsOwnInvites() = test {
        val made = person("ann") { friends.createInvite() }
        val code = assertIs<Validation.Valid<InviteLink>>(InviteLink.parse(made.link, ownDomain = null)).value.code
        val expected = OwnInvite(made.id, clock.now(), clock.now() + 7.days, code.takeLast(4), InviteState.OPEN)
        assertEquals(listOf(expected), friendsOf("ann").invites)
        assertFalse(code in friendsOf("ann").toString())
        assertEquals(emptyList(), friendsOf("bob").invites)

        clock.advance(1.days)
        val second = person("ann") { friends.createInvite() }
        send("bob", "ann", InviteTicket(code))
        assertEquals(listOf(made.id to InviteState.USED, second.id to InviteState.OPEN), friendsOf("ann").invites.map { it.id to it.state })
        clock.advance(6.days)
        assertEquals(listOf(second.id), friendsOf("ann").invites.map { it.id })
    }

    @Test
    fun revokedInviteMakesNormalRequest() = test {
        val invite = invite("ann")
        val id = friendsOf("ann").invites.single().id
        assertError(404, ApiErrorCode.NOT_FOUND) { person("bob") { friends.revokeInvite(id) } }
        assertError(404, ApiErrorCode.NOT_FOUND) { person("ann") { friends.revokeInvite("wrong") } }
        assertEquals(emptyList(), person("ann") { friends.revokeInvite(id) }.invites)
        assertError(404, ApiErrorCode.NOT_FOUND) { person("ann") { friends.revokeInvite(id) } }

        // The sender sees the same as with an unknown code.
        val revoked = send("bob", "ann", invite).sentRequests.single()
        val unknown = send("cat", "ann", InviteTicket("a".repeat(26))).sentRequests.single()
        assertEquals(unknown.copy(id = ""), revoked.copy(id = ""))
        assertEquals(List(2) { LetterKind.FRIEND_REQUEST }, friendsOf("ann").letters.map { it.kind })
    }

    @Test
    fun usedInviteStaysUsed() = test {
        send("bob", "ann", invite("ann"))
        val id = friendsOf("ann").invites.single().id
        assertError(409, ApiErrorCode.INVITE_USED) { person("ann") { friends.revokeInvite(id) } }
        assertFriends("ann", "bob")
    }

    @Test
    fun revokedInviteFreesItsPlace() = test {
        repeat(FriendLimits.MAX_OPEN_INVITES) { invite("ann") }
        person("ann") { friends.revokeInvite(friends.getFriends().invites.first().id) }
        invite("ann")
        val limit = ApiErrorValues(max = FriendLimits.MAX_OPEN_INVITES)
        assertError(429, ApiErrorCode.TOO_MANY_REQUESTS, ApiErrorReason.INVITES_FULL, limit) { person("ann") { friends.createInvite() } }
    }

    /** The key in a link has no meaning on one instance. The code decides. */
    @Test
    fun keyInInviteOfOwnInstanceHasNoEffect() = test {
        val invite = invite("ann")
        assertEquals(SentRequestState.SENT, send("bob", "nobody", invite.copy(keyId = "b".repeat(26))).sentRequests.single().state)
        assertEquals(1, send("bob", "ann", invite.copy(keyId = "b".repeat(26))).friends.size)
    }

    @Test
    fun acceptRejectsKeyWithoutNewLock() = test {
        send("ann", "bob")
        val letter = letter("bob").id
        assertError(409, ApiErrorCode.LOCK_CHANGED) { person("bob") { friends.acceptLetter(letter, "a".repeat(26)) } }
        person("bob") { friends.acceptLetter(letter) }
        assertFriends("ann", "bob")
    }

    @Test
    fun friendOnThisInstanceHasNoLock() = test {
        befriend("ann", "bob")
        val friend = friend("ann", "bob")
        assertNull(friend.newLock)
        assertError(409, ApiErrorCode.LOCK_CHANGED) { person("ann") { friends.confirmNewLock(friend.id, "x") } }
        assertError(404, ApiErrorCode.NOT_FOUND) { person("ann") { friends.confirmNewLock("wrong", "x") } }
    }
}
