package io.github.mr3zee.artlibrary.federation

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import java.sql.ResultSet
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant

/**
 * Two users act in a random order, through the real service and the real database. A failure shows the seed and all actions
 * of its walk. The same seed always gives the same walk.
 */
class ExplorationTest {
    private enum class Action { SEND, SEND_WITH_INVITE, CANCEL, ACCEPT, DECLINE, REMOVE, BLOCK, UNBLOCK, INVITE, WAIT }

    private data class Row(
        val account: String,
        val friendshipId: String,
        val state: String,
        val isCanceled: Boolean,
    )

    /** One user, with a small model of what the user agreed to. The model doesn't know the table of the service. */
    private class Side(val person: Person) {
        /** The end of the own request that waits. */
        var requestEnds: Instant? = null
        var isBlocking = false
        val invites = mutableMapOf<String, Instant>()

        fun wants(now: Instant) = requestEnds?.let { it > now } == true
    }

    private class Walk(val app: TestFederation, val seed: Int, name: String) {
        val random = Random(seed)
        val first = Side(app.person("first-$name"))
        val second = Side(app.person("second-$name"))
        val history = mutableListOf<String>()
        var areFriends = false

        fun other(side: Side) = if (side === first) second else first

        fun rows(): List<Row> = app.select(
            """
            SELECT account_id, friendship_id, state, is_canceled FROM friendship
            WHERE account_id IN ('${first.person.owner.id}', '${second.person.owner.id}') AND state <> 'ENDED'
                AND (expires_at IS NULL OR expires_at > timestamptz '${app.clock.now()}')
            """,
        ) { row: ResultSet -> Row(row.getString(1), row.getString(2), row.getString(3), row.getBoolean(4)) }
    }

    /** Runs a call. Returns the status when it fails with a status that the contract has. */
    private suspend fun tryCall(call: suspend () -> Unit): GrpcStatusCode? = try {
        call()
        null
    } catch (e: GrpcStatusException) {
        e.status.statusCode.also { assertTrue(it in EXPECTED, "$it") }
    }

    /** Does the action when the view of the user offers it. */
    private suspend fun Walk.run(action: Action, side: Side): GrpcStatusCode? {
        val me = side.person
        val other = other(side).person.name
        val view = me.view()
        return tryCall {
            when (action) {
                Action.SEND -> me.send(other)
                Action.SEND_WITH_INVITE -> me.send(other, other(side).invites.keys.randomOrNull(random) ?: "a".repeat(26))
                Action.CANCEL -> view.sentRequests.forEach { me.cancel(it.id) }
                Action.ACCEPT -> view.letters.randomOrNull(random)?.let { me.accept(it.id) }
                Action.DECLINE -> view.letters.randomOrNull(random)?.let { me.decline(it.id) }
                Action.REMOVE -> view.friends.forEach { me.remove(it.id) }
                Action.BLOCK -> me.block(other)
                Action.UNBLOCK -> me.unblockAll()
                Action.INVITE -> me.createInvite().let { side.invites[it.ticket.code] = app.clock.now() + 7.days }
                Action.WAIT -> app.clock.advance(random.nextInt(1, 9).days)
            }
        }
    }

    private fun Walk.checkRecords() {
        val rows = rows()
        fun of(side: Side) = rows.filter { it.account == side.person.owner.id }
        for (side in listOf(first, second)) {
            val own = of(side)
            assertTrue(own.size <= 1)
            val record = own.singleOrNull() ?: continue
            val theirs = of(other(side)).singleOrNull()
            when (record.state) {
                "ACTIVE" -> assertEquals("ACTIVE" to record.friendshipId, theirs?.let { it.state to it.friendshipId })
                "RECEIVED" -> assertEquals("SENT" to record.friendshipId, theirs?.let { it.state to it.friendshipId })
                "DECLINED" -> if (!record.isCanceled) {
                    assertEquals("SENT" to record.friendshipId, theirs?.let { it.state to it.friendshipId })
                }

                "SENT" -> assertTrue(theirs?.state != "SENT" && theirs?.state != "ACTIVE")
            }
        }
    }

    /** The view of each user must be what the model says. So a friendship needs the agreement of both users. */
    private suspend fun Walk.step() {
        val side = if (random.nextBoolean()) first else second
        val other = other(side)
        val action = Action.entries.random(random)
        app.clock.advance(random.nextInt(0, 180).minutes)
        val now = app.clock.now()
        val code = if (action == Action.SEND_WITH_INVITE) other.invites.keys.toList() else emptyList()
        val openCodes = code.filter { other.invites.getValue(it) > now }
        val hadLetter = side.person.view().letters.any { it.kind == io.github.mr3zee.artlibrary.friends.v1.LetterKind.FRIEND_REQUEST }
        val before = areFriends
        val status = run(action, side)
        history += "${side.person.name} $action ${status ?: "OK"}"

        val isFriendNow = side.person.view().friends.isNotEmpty()
        if (status == null) when (action) {
            Action.SEND, Action.SEND_WITH_INVITE -> {
                val hasInvite = openCodes.isNotEmpty() && !other.isBlocking
                if (other.wants(now)) assertTrue(isFriendNow, "Both users sent a request")
                if (isFriendNow) {
                    assertTrue(other.wants(now) || hasInvite, "The other user never agreed")
                    areFriends = true
                } else if (action == Action.SEND_WITH_INVITE || !side.wants(now)) {
                    side.requestEnds = now + 30.days
                }
            }

            Action.ACCEPT -> if (hadLetter && isFriendNow) {
                assertTrue(before || other.wants(now), "The other user never agreed")
                areFriends = true
            }

            Action.CANCEL -> side.requestEnds = null
            Action.REMOVE -> areFriends = false
            Action.BLOCK -> {
                side.isBlocking = true
                side.requestEnds = null
                areFriends = false
            }

            Action.UNBLOCK -> side.isBlocking = false
            Action.DECLINE, Action.INVITE, Action.WAIT -> Unit
        }
        if (areFriends) listOf(first, second).forEach { it.requestEnds = null }
        for (user in listOf(first, second)) {
            val view = user.person.view()
            assertEquals(areFriends, view.friends.isNotEmpty(), "${user.person.name} has a friend")
            assertEquals(user.wants(app.clock.now()), view.sentRequests.isNotEmpty(), "${user.person.name} has a request")
        }
        checkRecords()
    }

    /** After any walk, both users can become friends again. */
    private suspend fun Walk.recover() {
        for (side in listOf(first, second)) {
            run(Action.UNBLOCK, side)
            run(Action.REMOVE, side)
            run(Action.CANCEL, side)
        }
        app.clock.advance(1.days)
        first.person.send(second.person.name)
        // It accepts the request also when the user declined an earlier one.
        second.person.send(first.person.name)
        for (side in listOf(first, second)) assertEquals(1, side.person.view().friends.size)
        checkRecords()
    }

    private suspend fun walk(app: TestFederation, seed: Int, name: String, steps: Int, step: suspend Walk.() -> Unit) {
        val walk = Walk(app, seed, name)
        try {
            repeat(steps) { walk.step() }
            walk.recover()
        } catch (e: Throwable) {
            throw AssertionError("Seed $seed: ${e.message}\n${walk.history.joinToString("\n")}", e)
        }
    }

    @Test
    fun recordsStayEqualAndAccessNeedsBothUsers() = federationTest {
        repeat(WALKS) { walk(this, seed = it, name = "$it", steps = 40) { step() } }
    }

    /** The two users act at the same time. The result of a call isn't known, but the records are always consistent. */
    @Test
    fun recordsStayEqualForCallsAtTheSameTime() = federationTest {
        repeat(WALKS / 2) { seed ->
            walk(this, seed = 1_000 + seed, name = "p$seed", steps = 20) {
                app.clock.advance(random.nextInt(0, 6).hours)
                val actions = List(4) { Action.entries.filter { it != Action.WAIT }.random(random) }
                history += actions.toString()
                coroutineScope {
                    actions.mapIndexed { index, action -> async { run(action, if (index % 2 == 0) first else second) } }.awaitAll()
                }
                checkRecords()
            }
        }
    }

    private companion object {
        const val WALKS = 60

        val EXPECTED = setOf(
            GrpcStatusCode.NOT_FOUND, GrpcStatusCode.ALREADY_EXISTS, GrpcStatusCode.FAILED_PRECONDITION,
            GrpcStatusCode.RESOURCE_EXHAUSTED,
        )
    }
}
