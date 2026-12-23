package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.federation.friends.InviteCodes
import io.github.mr3zee.artlibrary.federation.v1.ConfirmFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.EndFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.RequestFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.friends.v1.AddInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.FederationMode
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition
import io.github.mr3zee.artlibrary.friends.v1.Friends
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsRequest
import io.github.mr3zee.artlibrary.friends.v1.InstanceErrorKind
import io.github.mr3zee.artlibrary.friends.v1.InstanceReachability
import io.github.mr3zee.artlibrary.friends.v1.LetterKind
import io.github.mr3zee.artlibrary.friends.v1.RemoveInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.RuleList
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.SetFederationModeRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.uuid.Uuid

/** Two instances with their own databases, and a network that the test controls. */
class RemoteFriendsTest {
    private fun Friends.condition() = friends.single().condition

    private fun assertEmpty(view: Friends) =
        assertEquals(0, view.friends.size + view.sentRequests.size + view.letters.size, "$view")

    // Friends.

    @Test
    fun becomesFriendsByAddress() = twoInstances {
        val sent = ann.send("kim@b.example").sentRequests.single()
        settle()
        assertEquals(sent, ann.view().sentRequests.single())
        val letter = kim.view().letters.single()
        assertEquals(Triple(LetterKind.FRIEND_REQUEST, "ann@a.example", ann.owner.displayName), Triple(letter.kind, letter.address.text, letter.displayName))
        assertFalse(letter.presence.hasNewLock)

        network.offline += "a.example"
        val waiting = kim.accept(letter.id)
        assertEquals(letter.id to FriendCondition.WAITING, waiting.friends.single().let { it.id to it.condition })
        settle()
        assertEquals(FriendCondition.WAITING, kim.view().condition())
        network.offline.clear()
        clock.advance(10.minutes)
        settle()
        assertEquals(FriendCondition.OPEN, kim.view().condition())
        val friend = ann.view().friends.single()
        // The ID of the request stays.
        assertEquals(Triple(sent.id, "kim@b.example", kim.owner.displayName), Triple(friend.id, friend.address.text, friend.displayName))
        assertEquals(listOf(emptyList(), emptyList<String>()), listOf(a.outbox(), b.outbox()))
        assertStatus(GrpcStatusCode.ALREADY_EXISTS) { ann.send("kim@b.example") }
        assertStatus(GrpcStatusCode.ALREADY_EXISTS) { ann.cancel(sent.id) }
    }

    @Test
    fun removalReachesTheOtherSide() = twoInstances {
        befriend()
        ann.removeFriend("kim")
        settle()
        assertEmpty(ann.view())
        assertEmpty(kim.view())
        // A new friendship has a new ID.
        befriend()
        assertEquals(FriendCondition.OPEN, kim.view().condition())
    }

    @Test
    fun senderLearnsNothing() = twoInstances {
        val names = listOf("declining", "blocking", "disabled").associateWith { b.person(it) }
        names.getValue("blocking").block("ann@a.example")
        b.settings.setAccountFederation(SetAccountFederationRequest { accountId = names.getValue("disabled").owner.id; enabled = false })
        val all = names.keys + "nobody"
        all.forEach { ann.send("$it@b.example") }
        settle()
        names.getValue("declining").let { it.decline(it.view().letters.single().id) }
        for (name in listOf("blocking", "disabled")) assertEmpty(names.getValue(name).view())
        settle()
        assertEquals(all.toList(), ann.view().sentRequests.map { it.address.userName })
        // Each one gets the same messages.
        assertEquals(all.toSet(), network.calls.mapNotNull { (it.request as? RequestFriendshipRequest)?.recipientUserName }.toSet())
        assertEquals(0, network.calls.count { it.from == "b.example" && it.request != null })
        clock.advance(30.days)
        assertEmpty(ann.view())
    }

    @Test
    fun cancelAndDecline() = twoInstances {
        ann.send("kim@b.example")
        settle()
        ann.cancelTo("kim")
        settle()
        assertEmpty(kim.view())

        ann.send("kim@b.example")
        settle()
        kim.declineFrom("ann")
        ann.cancelTo("kim")
        ann.send("kim@b.example")
        settle()
        assertEmpty(kim.view())
        // A change of mind accepts the newest request.
        kim.send("ann@a.example")
        settle()
        assertEquals(listOf(FriendCondition.OPEN, FriendCondition.OPEN), listOf(ann.view().condition(), kim.view().condition()))
    }

    @Test
    fun requestsThatCrossBecomeOneFriendship() = twoInstances {
        network.offline += setOf("a.example", "b.example")
        ann.send("kim@b.example")
        kim.send("ann@a.example")
        settle()
        network.offline.clear()
        clock.advance(10.minutes)
        settle()
        clock.advance(10.minutes)
        settle()
        for (person in listOf(ann, kim)) assertEquals(FriendCondition.OPEN, person.view().condition())
        assertEquals(a.friendshipId("kim@b.example"), b.friendshipId("ann@a.example"))
        kim.removeFriend("ann")
        settle()
        assertEmpty(ann.view())
    }

    @Test
    fun blocksReachTheOtherSideOnlyWhenItKnowsTheUser() = twoInstances {
        befriend()
        val lee = b.person("lee")
        ann.send("lee@b.example")
        settle()
        lee.blockDomain("a.example")
        settle()
        assertEquals(1, ann.view().sentRequests.size)
        ann.blockDomain("b.example")
        settle()
        assertEmpty(ann.view())
        assertEmpty(kim.view())
        kim.send("ann@a.example")
        settle()
        assertEmpty(ann.view())
        assertEquals(1, kim.view().sentRequests.size)
    }

    // Invites.

    @Test
    fun inviteWorksOneTime() = twoInstances {
        val ticket = kim.createInvite().ticket
        assertEquals(b.key.id, ticket.keyId)
        ann.send("kim@b.example", ticket.code, ticket.keyId)
        settle()
        for (person in listOf(ann, kim)) assertEquals(FriendCondition.OPEN, person.view().condition())
        val letter = kim.view().letters.single()
        assertEquals(LetterKind.INVITE_USED to "ann@a.example", letter.kind to letter.address.text)

        val eve = a.person("eve")
        eve.send("kim@b.example", ticket.code, ticket.keyId)
        settle()
        assertEquals(1, kim.view().friends.size)
        assertEquals(listOf(LetterKind.INVITE_USED, LetterKind.FRIEND_REQUEST), kim.view().letters.map { it.kind })
        kim.block("ann@a.example")
        assertEquals(listOf("eve"), kim.view().letters.map { it.address.userName })
    }

    @Test
    fun letterAboutAnInviteGoesWithTheFriendship() = twoInstances {
        suspend fun useInvite() {
            val ticket = kim.createInvite().ticket
            ann.send("kim@b.example", ticket.code, ticket.keyId)
            settle()
            assertEquals(LetterKind.INVITE_USED, kim.view().letters.single().kind)
        }
        for (end in listOf<suspend () -> Unit>({ ann.removeFriend("kim") }, { kim.removeFriend("ann") })) {
            useInvite()
            end()
            settle()
            assertEmpty(kim.view())
        }
        // The confirmation never arrives, so the friendship ends with it.
        val ticket = kim.createInvite().ticket
        ann.send("kim@b.example", ticket.code, ticket.keyId)
        settle()
        b.execute("UPDATE friendship SET state = 'CONFIRMING', expires_at = '${clock.now() + 1.days}' WHERE state = 'ACTIVE'")
        b.server.friends.cleanUp()
        assertEquals(1, kim.view().letters.size)
        clock.advance(2.days)
        b.server.friends.cleanUp()
        assertEmpty(kim.view())
    }

    @Test
    fun wrongInviteIsANormalRequest() = twoInstances {
        val ticket = kim.createInvite().ticket
        val lee = b.person("lee")
        for (code in listOf("a".repeat(26), ticket.code)) {
            // The second code belongs to another maker.
            ann.send("lee@b.example", code, ticket.keyId)
            settle()
            assertEquals(LetterKind.FRIEND_REQUEST, lee.view().letters.single().kind)
            assertEmpty(kim.view())
        }
        clock.advance(7.days)
        ann.send("kim@b.example", ticket.code, ticket.keyId)
        settle()
        assertEquals(LetterKind.FRIEND_REQUEST, kim.view().letters.single().kind)
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { ann.send("kim@b.example", ticket.code) }
    }

    /** A false certificate at the first contact gives another key. The request with the proof must not leave. */
    @Test
    fun inviteGoesOnlyToTheInstanceInTheLink() = twoInstances {
        val ticket = kim.createInvite().ticket
        ann.send("kim@b.example", ticket.code, "c".repeat(26))
        settle()
        clock.advance(2.days)
        settle()
        assertEquals(0, network.calls.count { it.request is RequestFriendshipRequest })
        // The code is still open. The user pastes the correct link.
        ann.send("kim@b.example", ticket.code, ticket.keyId)
        settle()
        assertEquals(FriendCondition.OPEN, ann.view().condition())
        assertEquals(0, ann.view().sentRequests.size)
    }

    @Test
    fun proofBelongsToOneRequest() = twoInstances {
        val code = kim.createInvite().ticket.code
        val eve = Stranger(b, "evil.example").introduce()
        val key = InviteCodes.key(addressOf("kim@b.example"), code)
        fun proof(id: Uuid, sender: String, maker: String = "kim@b.example") = InviteCodes.proof(key, id, addressOf(sender), addressOf(maker))
        val proofs = listOf<(Uuid) -> ByteArray>(
            // From a request that another instance got: the sender, the ID, and the maker are different.
            { proof(it, "ann@a.example") }, { proof(Uuid.random(), "eve@evil.example") }, { proof(it, "bob@evil.example") },
            { proof(it, "eve@evil.example", "lee@b.example") }, { ByteArray(32) }, { proof(it, "eve@evil.example") },
        )
        val friends = proofs.map { proof ->
            val id = Uuid.random()
            assertNull(eve.request("kim", id, proof = proof(id)))
            settle()
            kim.view().friends.size
        }
        assertEquals(listOf(0, 0, 0, 0, 0, 1), friends)
    }

    private fun addressOf(text: String) = FriendAddress(text.substringBefore('@'), text.substringAfter('@'))

    @Test
    fun fullMakerGetsANormalRequest() = twoInstances {
        val ticket = kim.createInvite().ticket
        b.execute(
            """
            INSERT INTO friendship (id, friendship_id, account_id, friend_user_name, friend_domain, display_name, state, is_own_request, is_canceled, started_at)
            SELECT gen_random_uuid(), gen_random_uuid(), '${kim.owner.id}', 'friend' || n, 'c.example', 'x', 'ACTIVE', false, false, now()
            FROM generate_series(1, 500) n
            """,
        )
        ann.send("kim@b.example", ticket.code, ticket.keyId)
        settle()
        assertEquals(1, ann.view().sentRequests.size)
        assertEquals(LetterKind.FRIEND_REQUEST, kim.view().letters.single().kind)
        assertEquals(1, b.select("SELECT 1 FROM friend_invite") { it.getInt(1) }.size)
    }

    // The friend asks again.

    @Test
    fun friendWhoLostTheRecordAsksAgain() = twoInstances {
        befriend()
        val old = kim.friendId("ann")
        a.execute("DELETE FROM friendship")
        ann.send("kim@b.example")
        settle()
        val view = kim.view()
        assertEquals(old to FriendCondition.OPEN, view.friends.single().let { it.id to it.condition })
        assertEquals(LetterKind.ASKS_AGAIN, view.letters.single().kind)
        val new = kim.accept(view.letters.single().id)
        assertEquals(0, new.letters.size)
        assertTrue(new.friends.single().id != old)
        settle()
        assertEquals(FriendCondition.OPEN, ann.view().condition())
        assertEquals(a.friendshipId("kim@b.example"), b.friendshipId("ann@a.example"))
    }

    @Test
    fun declineOfAFriendWhoAsksAgainKeepsTheFriendship() = twoInstances {
        befriend()
        a.execute("DELETE FROM friendship")
        ann.send("kim@b.example")
        settle()
        kim.declineFrom("ann")
        ann.cancelTo("kim")
        ann.send("kim@b.example")
        settle()
        assertEquals(1 to 0, kim.view().let { it.friends.size to it.letters.size })
        // After the end of the old friendship, the user can still accept.
        kim.removeFriend("ann")
        assertEmpty(kim.view())
        kim.send("ann@a.example")
        settle()
        assertEquals(FriendCondition.OPEN, ann.view().condition())
    }

    // Delivery.

    @Test
    fun onlySignedAnswersChangeRecords() = twoInstances {
        ann.send("kim@b.example")
        settle()
        kim.acceptFrom("ann")
        network.fate = { Fate.ANSWER_LOST }
        settle()
        // The other side knows it already, and this side doesn't.
        assertEquals(FriendCondition.OPEN to FriendCondition.WAITING, ann.view().condition() to kim.view().condition())
        assertEquals(listOf("CONFIRM"), b.outbox())
        network.fate = { Fate.ARRIVES }
        clock.advance(10.minutes)
        settle()
        assertEquals(FriendCondition.OPEN, kim.view().condition())
    }

    /** Only a signed NOT_FOUND ends an accepted request. */
    @Test
    fun forgedNotFoundEndsNothing() = twoInstances {
        ann.send("kim@b.example")
        settle()
        kim.acceptFrom("ann")
        network.fate = { Fate.FORGED }
        repeat(5) {
            clock.advance(6.hours)
            settle()
        }
        assertEquals(FriendCondition.WAITING, kim.view().condition())
        network.fate = { Fate.ARRIVES }
        clock.advance(12.hours)
        settle()
        assertEquals(FriendCondition.OPEN, kim.view().condition())
    }

    @Test
    fun signedNotFoundEndsAnAcceptedRequest() = twoInstances {
        ann.send("kim@b.example")
        settle()
        a.execute("DELETE FROM friendship")
        kim.acceptFrom("ann")
        settle()
        assertEmpty(kim.view())
    }

    @Test
    fun retriesWithLongerDelays() = twoInstances {
        ann.send("kim@b.example")
        settle()
        network.offline += "b.example"
        ann.cancelTo("kim")
        val delays = List(12) {
            network.settle()
            val next = a.select("SELECT next_try_at FROM outbox") { it.getTimestamp(1).toInstant().epochSecond }.single()
            val delay = (next - clock.now().epochSeconds).seconds
            clock.advance(6.hours + 75.minutes)
            delay
        }
        delays.take(9).forEachIndexed { index, delay ->
            assertTrue(delay in 1.minutes * (1 shl index) * 0.79..1.minutes * (1 shl index) * 1.21, "$delays")
        }
        assertTrue(delays.last() <= 6.hours * 1.2, "$delays")
        // The message is lost only after 30 days.
        clock.advance(30.days)
        a.server.friends.cleanUp()
        assertEquals(emptyList(), a.outbox())
    }

    @Test
    fun offlineInstanceGetsOneTestMessage() = twoInstances {
        val names = List(12) { "user$it" }
        ann.send("kim@b.example")
        settle()
        network.offline += "b.example"
        network.calls.clear()
        names.forEach { ann.send("$it@b.example") }
        settle()
        fun requests() = network.calls.count { it.request is RequestFriendshipRequest }
        assertEquals(5, requests())
        clock.advance(2.hours)
        settle()
        assertEquals(6, requests())
        network.offline.clear()
        clock.advance(6.hours)
        settle()
        assertEquals(emptyList(), a.outbox())
    }

    @Test
    fun keepsTheOrderOfOnePair() = twoInstances {
        network.offline += "b.example"
        repeat(2) {
            ann.send("kim@b.example")
            settle()
            ann.cancelTo("kim")
        }
        ann.send("kim@b.example")
        // The requests that ended don't go out any more.
        assertEquals(listOf("END", "END", "REQUEST"), a.outbox())
        network.offline.clear()
        network.calls.clear()
        clock.advance(1.days)
        settle()
        val kinds = network.calls.mapNotNull { it.request }.map { it::class }
        assertTrue(kinds.indexOfFirst { it.toString().contains("RequestFriendship") } == kinds.lastIndex, "$kinds")
        assertEquals(1, kim.view().letters.size)
    }

    @Test
    fun endAfterACallThatIsStillOpen() = twoInstances {
        ann.send("kim@b.example")
        settle()
        kim.acceptFrom("ann")
        network.beforeAnswer = { call ->
            if (call.request is ConfirmFriendshipRequest) {
                network.beforeAnswer = {}
                kim.removeFriend("ann")
            }
        }
        settle()
        // The answer OK is about a friendship that the user ended.
        assertEmpty(kim.view())
        assertEmpty(ann.view())
    }

    @Test
    fun outboxAndInboxSurviveARestart() {
        val clock = TestClock()
        val network = TestNetwork()
        val b = TestFederation("b.example", clock = clock, network = network)
        val first = TestFederation("a.example", clock = clock, network = network)
        val library = first.library
        val ann = first.person("ann")
        val kim = b.person("kim")
        network.offline += "b.example"
        runBlocking { ann.send("kim@b.example") }
        first.close()
        fun restart() = TestFederation(
            "a.example", clock = clock, network = network, database = first.database, keyFile = first.keyFile, library = library,
        )
        restart().use { a ->
            runBlocking {
                network.offline.clear()
                repeat(2) {
                    a.contact.delivery.run()
                    clock.advance(6.seconds)
                }
                // The other instance answered and stopped before it handled the request.
                assertEquals(1, b.select("SELECT 1 FROM inbox") { it.getInt(1) }.size)
                assertEquals(emptyList(), a.outbox())
                network.settle()
                kim.acceptFrom("ann")
                network.fate = { Fate.ANSWER_LOST }
                network.settle()
            }
        }
        restart().use { a ->
            b.use {
                runBlocking {
                    network.fate = { Fate.ARRIVES }
                    clock.advance(1.hours)
                    network.settle()
                    assertEquals(FriendCondition.OPEN, kim.view().condition())
                    assertEquals(FriendCondition.OPEN, Person(a, ann.owner).view().condition())
                }
            }
        }
    }

    /** The requests that the service stored before it could send them. */
    @Test
    fun migrationSendsOldRequests() {
        val config = TestPostgres.createDatabase()
        DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
            fun run(file: String) = connection.createStatement().use {
                it.execute(checkNotNull(javaClass.getResource("/db/federation/$file")).readText())
            }
            run("V1__friends_on_one_instance.sql")
            connection.createStatement().use {
                it.execute(
                    """
                    INSERT INTO friendship (id, friendship_id, account_id, friend_user_name, friend_domain, state, is_own_request, is_canceled, started_at, expires_at, ended_at)
                    SELECT gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'kim', 'b.example', s, true, false, now(),
                        CASE s WHEN 'SENT' THEN now() + interval '1 day' END, CASE s WHEN 'ENDED' THEN now() END
                    FROM unnest(ARRAY['SENT', 'SENT', 'ENDED']) s
                    """,
                )
            }
            run("V2__friends_on_other_instances.sql")
            connection.createStatement().use { statement ->
                val rows = statement.executeQuery(
                    "SELECT count(*), count(DISTINCT f.id), (SELECT count(*) FROM peer) FROM outbox o JOIN friendship f ON f.id = o.record_id " +
                        "AND f.state = 'SENT' AND o.kind = 'REQUEST' AND o.friendship_id = f.friendship_id AND o.expires_at = f.expires_at",
                )
                rows.next()
                assertEquals(listOf(2, 2, 1), List(3) { rows.getInt(it + 1) })
            }
        }
    }

    // The rules of the administrator.

    private suspend fun TestFederation.block(domain: String): String = settings.addInstanceRule(AddInstanceRuleRequest {
        list = RuleList.BLOCK
        pattern = domain
    }).settings.rules.last().id

    @Test
    fun blockOfAnInstancePausesInBothDirections() = twoInstances {
        befriend()
        val rule = a.block("*.b.example")
        assertEquals(FriendCondition.PAUSED, ann.view().condition())
        val id = a.friendshipId("kim@b.example")
        network.calls.clear()
        ann.removeFriend("kim")
        settle()
        // The message waits, because no contact is allowed.
        assertEquals(emptyList(), network.calls)
        assertEquals(listOf("END"), a.outbox())
        assertEquals(1, kim.view().friends.size)
        kim.removeFriend("ann")
        settle()
        // The other administrator can change the rule, so the refusal isn't final.
        assertEquals(listOf("END"), b.outbox())
        a.settings.removeInstanceRule(RemoveInstanceRuleRequest { ruleId = rule })
        clock.advance(1.days)
        settle()
        assertEquals(emptyList(), a.outbox() + b.outbox())
        assertEquals(1, network.calls.count { (it.request as? EndFriendshipRequest)?.friendshipId?.toByteArray().contentEquals(id.toByteArray()) && it.from == "a.example" })
    }

    @Test
    fun accountWithoutFederationIsPaused() = twoInstances {
        befriend()
        val kimKey = Caller(b)
        suspend fun set(isEnabled: Boolean) =
            a.settings.setAccountFederation(SetAccountFederationRequest { accountId = ann.owner.id; enabled = isEnabled })
        val id = a.friendshipId("kim@b.example")
        assertNull(kimKey.read(a, id))
        set(false)
        assertEquals(FriendCondition.PAUSED, ann.view().condition())
        assertEquals(FederationError.FRIENDSHIP_PAUSED, kimKey.read(a, id))
        set(true)
        assertNull(kimKey.read(a, id))
        assertEquals(FriendCondition.OPEN, ann.view().condition())
    }

    private class Caller(val app: TestFederation) {
        suspend fun read(owner: TestFederation, id: Uuid) = Stranger(owner, "b.example", app.contact.keys.current).read(id, from = "kim")
    }

    @Test
    fun modeOffStopsAllContact() = twoInstances {
        a.settings.setFederationMode(SetFederationModeRequest { mode = FederationMode.OFF })
        kim.send("ann@a.example")
        settle()
        assertEmpty(ann.view())
        assertEquals(1, kim.view().sentRequests.size)
        assertEquals(0, a.select("SELECT 1 FROM inbox") { it.getInt(1) }.size)
    }

    // What the administrator sees.

    @Test
    fun administratorSeesOnlyDomainsWithFriends() = twoInstances {
        suspend fun known() = a.settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings.knownInstances
        ann.send("kim@b.example")
        settle()
        assertEquals(emptyList(), known())
        kim.acceptFrom("ann")
        settle()
        val known = known().single()
        assertEquals("b.example" to InstanceReachability.REACHABLE, known.domain to known.reachability)
        assertFalse(known.presence.hasLastError || known.newLock)

        network.offline += "b.example"
        clock.advance(25.hours)
        settle()
        val offline = known().single()
        assertEquals(InstanceReachability.NOT_REACHABLE, offline.reachability)
        assertEquals(InstanceErrorKind.NO_CONNECTION to "2026-12-23", offline.lastError.kind to offline.lastError.day)
        ann.removeFriend("kim")
        assertEquals(emptyList(), known())
    }

    @Test
    fun softwareVersionIsOnlyForFriends() = twoInstances {
        suspend fun hasVersion(caller: Stranger) = a.contact.capabilities.capabilities(caller.caller).presence.hasSoftwareVersion
        val realKey = b.contact.keys.current
        assertFalse(hasVersion(Stranger(a, "b.example", realKey)))
        befriend()
        assertTrue(hasVersion(Stranger(a, "b.example", realKey)))
        assertFalse(hasVersion(Stranger(a, "b.example")))
        assertFalse(hasVersion(Stranger(a, "c.example", realKey)))
    }

    /** The sender canceled, and the message about it is still on its way. The card of the other user must not disappear. */
    @Test
    fun theAddressOfADeclinedLetterMakesANewRequest() = twoInstances {
        ann.send("kim@b.example")
        settle()
        kim.declineFrom("ann")
        network.fate = { Fate.REQUEST_LOST }
        ann.cancelTo("kim")
        network.settle()
        network.fate = { Fate.ARRIVES }
        assertEquals(1, kim.send("ann@a.example").sentRequests.size)
        clock.advance(1.hours)
        settle()
        assertEquals(1, kim.view().sentRequests.size)
        ann.acceptFrom("kim")
        settle()
        assertEquals(listOf(FriendCondition.OPEN), (ann.view().friends + kim.view().friends).map { it.condition }.distinct())
    }

    @Test
    fun theAddressOfADeclinedLetterMakesAFriendWhenTheSenderStillWaits() = twoInstances {
        ann.send("kim@b.example")
        settle()
        kim.declineFrom("ann")
        kim.send("ann@a.example")
        settle()
        assertEquals(listOf(1, 1), listOf(ann, kim).map { it.view().friends.size })
        assertEquals(listOf(FriendCondition.OPEN), (ann.view().friends + kim.view().friends).map { it.condition }.distinct())
    }

    /** P-052: a paused account gets no letters. But when its user sent a request before, both users agree already. */
    @Test
    fun crossingRequestsMeetAlsoDuringAPause() = twoInstances {
        kim.send("ann@a.example")
        fun rule(isEnabled: Boolean) = SetAccountFederationRequest { accountId = kim.owner.id; enabled = isEnabled }
        b.settings.setAccountFederation(rule(false))
        ann.send("kim@b.example")
        settle()
        assertEquals(listOf("CONFIRMING"), b.states())
        assertEquals(listOf(FriendCondition.PAUSED), kim.view().friends.map { it.condition })
        assertEquals(FederationError.NOT_FRIENDS, Stranger(b, "a.example", a.contact.keys.current).read(Uuid.random(), "ann"))
        b.settings.setAccountFederation(rule(true))
        settle()
        assertEquals(listOf("ACTIVE", "ACTIVE"), a.states() + b.states())
    }
}
