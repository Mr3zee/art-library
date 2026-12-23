package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.friends.v1.AddInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition
import io.github.mr3zee.artlibrary.friends.v1.Friends
import io.github.mr3zee.artlibrary.friends.v1.LetterKind
import io.github.mr3zee.artlibrary.friends.v1.RemoveInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.RuleList
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant
import kotlin.uuid.Uuid

/**
 * Two users on two services with their own databases. The users act in a random order, also while a message is on its way. The network
 * loses requests and answers, and requests arrive late and in another order. A failure shows the seed and all actions of its walk. The same
 * seed always gives the same walk.
 */
class RemoteExplorationTest {
    private enum class Action { SEND, SEND_WITH_INVITE, CANCEL, ACCEPT, DECLINE, REMOVE, BLOCK, UNBLOCK, INVITE, PAUSE, CONTINUE, ROTATE }

    /** A user, with a small model of the agreement. The model doesn't know the table of the service. */
    private class Side(val app: TestFederation, val person: Person, val domain: String) {
        /** The last decision of the user was for the friendship. */
        var agrees = false
        var isBlocking = false
        var rule: String? = null
        val invites = mutableMapOf<String, Instant>()
        val address get() = "${person.name}@$domain"
    }

    private class Walk(val world: TwoInstances, val seed: Int) {
        val random = Random(seed)
        val sides = listOf(
            Side(world.a, world.a.person("first$seed"), "a.example"),
            Side(world.b, world.b.person("second$seed"), "b.example"),
        )
        val history = mutableListOf<String>()
        var friendships = 0

        fun other(side: Side) = sides.single { it !== side }
    }

    private suspend fun tryCall(call: suspend () -> Unit): GrpcStatusCode? = try {
        call()
        null
    } catch (e: GrpcStatusException) {
        e.status.statusCode.also { assertTrue(it in EXPECTED, "$it") }
    }

    private suspend fun Walk.act(action: Action, side: Side) {
        val me = side.person
        val view = me.view()
        val other = other(side)
        val status = tryCall {
            when (action) {
                Action.SEND -> {
                    me.send(other.address)
                    side.agrees = true
                }

                Action.SEND_WITH_INVITE -> {
                    me.send(other.address, other.invites.keys.randomOrNull(random) ?: "a".repeat(26), other.app.key.id)
                    side.agrees = true
                }

                Action.CANCEL -> view.sentRequests.forEach {
                    me.cancel(it.id)
                    side.agrees = false
                }

                Action.ACCEPT -> view.letters.randomOrNull(random)?.takeIf { it.kind != LetterKind.INVITE_USED }?.let {
                    me.accept(it.id)
                    side.agrees = true
                }

                Action.DECLINE -> view.letters.randomOrNull(random)?.let {
                    me.decline(it.id)
                    // The friendship and the sent request stay.
                    if (view.friends.isEmpty() && view.sentRequests.isEmpty()) side.agrees = false
                }

                Action.REMOVE -> view.friends.forEach {
                    me.remove(it.id)
                    side.agrees = false
                }

                Action.BLOCK -> {
                    if (random.nextBoolean()) me.block(other.address) else me.blockDomain(other.domain)
                    side.agrees = false
                    side.isBlocking = true
                }

                Action.UNBLOCK -> {
                    me.unblockAll()
                    side.isBlocking = false
                }

                Action.INVITE -> side.invites[me.invite()] = world.clock.now() + 7.days
                Action.PAUSE -> pause(side)
                Action.CONTINUE -> endPause(side)
                Action.ROTATE -> side.app.settings.startKeyRotation(StartKeyRotationRequest {})
            }
        }
        history += "${me.name} $action ${status ?: "OK"}"
    }

    private suspend fun Walk.pause(side: Side) {
        if (random.nextBoolean()) {
            side.app.settings.setAccountFederation(SetAccountFederationRequest { accountId = side.person.owner.id; enabled = false })
        } else if (side.rule == null) {
            val request = AddInstanceRuleRequest { list = RuleList.BLOCK; pattern = other(side).domain }
            side.rule = side.app.settings.addInstanceRule(request).settings.rules.last().id
        }
    }

    private suspend fun endPause(side: Side) {
        side.app.settings.setAccountFederation(SetAccountFederationRequest { accountId = side.person.owner.id; enabled = true })
        side.rule?.let { id -> side.app.settings.removeInstanceRule(RemoveInstanceRuleRequest { ruleId = id }) }
        side.rule = null
    }

    /** Access needs the agreement of both users. An open invite is the agreement of its maker. */
    private suspend fun Walk.check() {
        val now = world.clock.now()
        for (side in sides) {
            val view = side.person.view()
            assertTrue(view.friends.size + view.sentRequests.size <= 1, "$view")
            if (view.friends.isEmpty()) continue
            // The invite was open when the request arrived, and that can be some days before this check.
            val usedInvite = side.invites.values.any { it > now - 12.days }
            assertTrue((side.agrees || usedInvite) && !side.isBlocking, "${side.person.name} has a friend without an agreement")
            side.agrees = true
        }
        for (side in sides) {
            val owner = other(side)
            val id = side.app.select(
                "SELECT friendship_id FROM friendship WHERE account_id = '${side.person.owner.id}' AND state IN ('ACTIVE', 'CONFIRMING')",
            ) { Uuid.parse(it.getString(1)) }.singleOrNull() ?: continue
            if (random.nextInt(4) != 0) continue
            val isPaused = owner.rule != null
            // The guard refuses the call before this check.
            if (isPaused) continue
            val key = side.app.contact.keys.current
            val error = Stranger(owner.app, side.domain, key).read(id, side.person.name)
            history += "${side.person.name} reads: ${error ?: "OK"}"
            if (error == null) {
                assertEquals(listOf(FriendCondition.OPEN), owner.person.view().friends.map { it.condition }, "Only an open friendship gives access")
                for (user in sides) assertTrue(user.agrees || user.invites.isNotEmpty(), "${user.person.name} never agreed")
                friendships++
            } else {
                assertTrue(error == FederationError.NOT_FRIENDS || error == FederationError.FRIENDSHIP_PAUSED, "$error")
            }
        }
    }

    private suspend fun Walk.moveMessages() {
        for (side in sides.shuffled(random)) {
            if (random.nextBoolean()) side.app.contact.messages.handleInbox()
            if (random.nextInt(3) != 0) side.app.contact.delivery.run()
        }
        if (random.nextBoolean()) world.network.deliverLateRequests(random)
    }

    private suspend fun Walk.step() {
        act(ACTIONS.random(random), sides.random(random))
        repeat(random.nextInt(3)) { moveMessages() }
        check()
        if (random.nextInt(3) == 0) {
            world.network.dropLateRequests()
            world.clock.advance(if (random.nextInt(8) == 0) random.nextInt(1, 12).days else random.nextInt(1, 40).hours)
        } else {
            world.clock.advance(1.minutes)
        }
    }

    /** All messages arrive. */
    private suspend fun Walk.calmDown() {
        world.network.dropLateRequests()
        world.network.fate = { Fate.ARRIVES }
        world.network.beforeAnswer = {}
        for (side in sides) endPause(side)
        repeat(8) {
            world.clock.advance(8.hours)
            world.settle()
        }
        // The hourly job deletes the messages that are older than 30 days.
        for (side in sides) side.app.server.friends.cleanUp()
        for (side in sides) assertEquals(emptyList(), side.app.waitingMessages(), "Messages remain at ${world.clock.now()}")
    }

    private fun TestFederation.waitingMessages(): List<String> = select(
        """
        SELECT concat_ws(' ', o.kind, o.friend_user_name, 'failures', o.failures, 'next', o.next_try_at, 'invite', o.invite_key_id, 'record', f.state,
            'keys', left(encode(f.friend_key, 'hex'), 6), left(encode(p.pinned_key, 'hex'), 6), left(encode(p.offered_key, 'hex'), 6),
            left(encode(p.candidate_key, 'hex'), 6), 'peer', p.call_failures, p.call_at, p.load_at, p.last_error)
        FROM outbox o JOIN friendship f ON f.id = o.record_id JOIN peer p ON p.domain = o.friend_domain
        UNION ALL SELECT concat_ws(' ', 'inbox', kind, failures) FROM inbox
        """,
    ) { it.getString(1) }

    private fun Friends.state(): String = when {
        friends.isNotEmpty() -> "FRIEND"
        sentRequests.isNotEmpty() -> "SENT"
        letters.any { it.kind != LetterKind.INVITE_USED } -> "LETTER"
        else -> "-"
    }

    private suspend fun Walk.checkEnd(): String {
        val views = sides.map { it.person.view() }
        val states = views.map { it.state() }.sorted().joinToString("/")
        if (states == "FRIEND/FRIEND" && views.all { it.friends.single().condition == FriendCondition.OPEN }) {
            val ids = sides.map { it.app.friendshipId(other(it).address) }
            if (ids[0] != ids[1]) return "FRIEND/FRIEND with two IDs"
        }
        return states
    }

    /** Both users remove everything, and one of them adds the other again. */
    private suspend fun Walk.recover() {
        for (side in sides) {
            for (action in listOf(Action.UNBLOCK, Action.REMOVE, Action.CANCEL)) act(action, side)
        }
        calmDown()
        for (side in sides) act(Action.REMOVE, side)
        calmDown()
        for (side in sides) side.person.view().letters.forEach { side.person.decline(it.id) }
        sides[0].person.send(sides[1].address)
        calmDown()
        // The first try can accept a declined request that the sender doesn't have any more. Then nothing is left, and a second try works.
        if (sides[0].person.view().state() == "-") sides[0].person.send(sides[1].address)
        calmDown()
        // It accepts the request also when the user declined an earlier one.
        sides[1].person.send(sides[0].address)
        calmDown()
        assertEquals("FRIEND/FRIEND", checkEnd(), "After the recovery: ${sides.map { it.person.view() }}")
    }

    @Test
    fun recordsConvergeAndAccessNeedsBothUsers() = twoInstances {
        val ends = sortedMapOf<String, Int>()
        var reads = 0
        for (seed in FIRST..FIRST + WALKS - 1) {
            val walk = Walk(this, seed)
            try {
                network.fate = { FATES.random(walk.random) }
                network.beforeAnswer = {
                    if (walk.random.nextInt(6) == 0) {
                        walk.act(ACTIONS.filter { it != Action.ROTATE }.random(walk.random), walk.sides.random(walk.random))
                    }
                }
                repeat(STEPS) { walk.step() }
                walk.calmDown()
                walk.check()
                ends.merge(walk.checkEnd(), 1, Int::plus)
                walk.recover()
                reads += walk.friendships
            } catch (e: Throwable) {
                throw AssertionError("Seed $seed: ${e.message}\n${walk.history.joinToString("\n")}", e)
            }
        }
        println("End states: $ends, reads: $reads")
        assertTrue(ends.keys.all { it in KNOWN }, "$ends")
        assertTrue(ends.getValue("FRIEND/FRIEND") > 0 && reads > WALKS / 4, "$ends, $reads")
    }

    private companion object {
        val FIRST = (System.getenv("WALK_SEED") ?: "1").toInt()
        const val WALKS = 25
        const val STEPS = 30
        val FATES = Fate.entries + List(3) { Fate.ARRIVES }

        /** Some actions are more frequent, so that most steps change something. */
        val ACTIONS = Action.entries + List(5) { Action.SEND } + List(5) { Action.ACCEPT } + List(2) { Action.UNBLOCK } +
            List(2) { Action.CONTINUE } + Action.SEND_WITH_INVITE + Action.INVITE

        val EXPECTED = setOf(
            GrpcStatusCode.NOT_FOUND, GrpcStatusCode.ALREADY_EXISTS, GrpcStatusCode.FAILED_PRECONDITION, GrpcStatusCode.PERMISSION_DENIED,
            GrpcStatusCode.RESOURCE_EXHAUSTED, GrpcStatusCode.ABORTED,
        )

        /** Equal, or one of the states in "What remains" of `docs/federation.md`. */
        val KNOWN = setOf(
            "-/-", "FRIEND/FRIEND", "LETTER/SENT", "-/SENT", "-/LETTER", "-/FRIEND",
            // Each request arrived while the other side was paused, and a paused account gets no requests (P-052).
            "SENT/SENT",
        )
    }
}
