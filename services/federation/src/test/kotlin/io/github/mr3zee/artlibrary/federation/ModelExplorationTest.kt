package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.federation.friends.ConfirmResult
import io.github.mr3zee.artlibrary.federation.friends.EndResult
import io.github.mr3zee.artlibrary.federation.friends.FriendRequest
import io.github.mr3zee.artlibrary.federation.friends.Friendship
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState
import io.github.mr3zee.artlibrary.federation.friends.LocalAccount
import io.github.mr3zee.artlibrary.federation.friends.Recipient
import io.github.mr3zee.artlibrary.federation.friends.ReadResult
import io.github.mr3zee.artlibrary.federation.friends.Records
import io.github.mr3zee.artlibrary.federation.friends.accept
import io.github.mr3zee.artlibrary.federation.friends.decline
import io.github.mr3zee.artlibrary.federation.friends.end
import io.github.mr3zee.artlibrary.federation.friends.endMain
import io.github.mr3zee.artlibrary.federation.friends.isOpenRequest
import io.github.mr3zee.artlibrary.federation.friends.needsEndMessage
import io.github.mr3zee.artlibrary.federation.friends.newRequest
import io.github.mr3zee.artlibrary.federation.friends.receive
import io.github.mr3zee.artlibrary.federation.friends.receiveConfirm
import io.github.mr3zee.artlibrary.federation.friends.receiveConfirmAnswer
import io.github.mr3zee.artlibrary.federation.friends.receiveEnd
import io.github.mr3zee.artlibrary.federation.friends.receiveRead
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.Instant
import kotlin.uuid.Uuid

/**
 * Explores every order of the actions and the messages of two users on two instances, with the real transition functions and
 * without a database: late, lost, and repeated messages, lost answers, and answers that arrive after a change.
 */
class ModelExplorationTest {
    private enum class Kind { REQUEST, CONFIRM, END }

    private data class Message(val kind: Kind, val id: Uuid, val superseded: Uuid? = null, val hasInvite: Boolean = false)

    /** The answer that is on its way back. [commonId] is `null` for NOT_FOUND. */
    private data class Answer(val message: Message, val commonId: Uuid?)

    /**
     * One instance.
     *
     * @property agreed the IDs of the requests that the user sent or accepted
     * @property wants the last action of the user was an agreement
     */
    private data class Side(
        val records: Records = Records(null),
        val seen: Set<Uuid> = emptySet(),
        val inbox: List<Message> = emptyList(),
        val outbox: List<Message> = emptyList(),
        val answer: Answer? = null,
        val sent: Int = 0,
        val isBlocking: Boolean = false,
        val hasInvite: Boolean = false,
        val wants: Boolean = false,
        val agreed: Set<Uuid> = emptySet(),
    ) {
        val main get() = records.main

        /** The store does the same with the rows. */
        fun store(rows: List<Friendship>): Side {
            val ended = records.idsThatEndWith(rows)
            return copy(
                records = records.after(rows).normalized(),
                outbox = outbox.filter { it.kind == Kind.END || it.id !in ended },
            )
        }

        /** Two states that differ only in the IDs of the rows are equal. */
        private fun Records.normalized() = Records(main?.copy(id = MAIN), waiting?.copy(id = WAITING))
    }

    private data class State(val sides: List<Side>) {
        fun with(index: Int, side: Side) = State(sides.mapIndexed { i, old -> if (i == index) side else old })
        val isQuiet get() = sides.all { it.inbox.isEmpty() && it.outbox.isEmpty() && it.answer == null }
    }

    /** @property requests the number of requests that the two users can send */
    private class Rules(val requests: List<Int>, val actions: Set<String>, val hasInvites: Boolean = false)

    private fun Side.send(index: Int, withInvite: Boolean): Side {
        val id = IDS[index][sent]
        val request = newRequest(USERS[index], ADDRESSES[1 - index], recipientId = null, KEY, NOW).copy(friendshipId = id)
        return store(listOfNotNull(main?.end(NOW), request))
            .copy(sent = sent + 1, wants = true, agreed = agreed + id)
            .let { it.copy(outbox = it.outbox + Message(Kind.REQUEST, id, hasInvite = withInvite)) }
    }

    private fun Side.accept(request: Friendship): Side {
        val rows = records.accept(request, KEY, NOW)
        return store(rows).copy(wants = true, agreed = agreed + request.friendshipId)
            .let { it.copy(outbox = it.outbox + Message(Kind.CONFIRM, request.friendshipId)) }
    }

    private fun Side.endByUser(): Side {
        val old = checkNotNull(main)
        return store(records.endMain(NOW)).copy(wants = false).let { it.copy(outbox = it.outbox + Message(Kind.END, old.friendshipId)) }
    }

    private fun actions(state: State, index: Int, rules: Rules): List<Pair<String, State>> = buildList {
        val side = state.sides[index]
        val main = side.main
        fun add(name: String, next: Side) {
            if (name in rules.actions) add(name to state.with(index, next))
        }
        val canSend = side.sent < rules.requests[index] && !side.isBlocking
        if (canSend && (main == null || main.state == FriendshipState.DECLINED && !main.isOpenRequest)) {
            add("send", side.send(index, withInvite = false))
            if (rules.hasInvites) add("send with invite", side.send(index, withInvite = true))
        }
        side.records.all.filter { it.state == FriendshipState.RECEIVED }.forEach {
            add("accept", side.accept(it))
            add("decline", side.store(listOf(it.decline())).copy(wants = side.wants && it.isWaiting))
        }
        // The user writes the address on an empty card.
        if (main?.state == FriendshipState.DECLINED && main.isOpenRequest) add("accept", side.accept(main))
        if (main != null && main.needsEndMessage) add("end", side.endByUser())
        if (main != null && main.expiresAt != null) add("expire", side.store(side.records.endMain(NOW)).copy(wants = false))
        if (!side.isBlocking) {
            val blocked = if (main == null) side else {
                val rows = listOfNotNull(side.records.waiting?.end(NOW), main.end(NOW))
                val messages = if (main.needsEndMessage) listOf(Message(Kind.END, main.friendshipId)) else emptyList()
                side.store(rows).let { it.copy(outbox = it.outbox + messages) }
            }
            add("block", blocked.copy(isBlocking = true, wants = false))
        } else {
            add("unblock", side.copy(isBlocking = false))
        }
    }

    /** The instance handles the oldest message of its inbox. */
    private fun Side.handle(index: Int): Side {
        val message = inbox.first()
        val rest = copy(inbox = inbox.drop(1), seen = seen + message.id)
        if (message.kind == Kind.END) {
            val result = records.receiveEnd(message.id, KEY, NOW)
            return if (result is EndResult.Done) rest.copy(seen = seen).store(result.rows) else rest
        }
        val isSeen = message.id in seen || records.all.any { it.matches(message.id) }
        val recipient = Recipient(
            USERS[index].id, records, isBlocking, isSeen, message.hasInvite && hasInvite, friends = 0, waiting = 0, waitingOfOwner = 0,
        )
        val received = recipient.receive(FriendRequest(message.id, ADDRESSES[1 - index], "x", senderId = null, KEY, NOW))
        val next = rest.store(received.rows)
        val agreed = received.agreed ?: return next
        return next.copy(
            outbox = next.outbox + Message(Kind.CONFIRM, agreed.friendshipId, agreed.supersededId),
            hasInvite = hasInvite && !received.usesInvite,
            wants = true,
            agreed = next.agreed + if (received.usesInvite) setOf(message.id) else emptySet(),
        )
    }

    private fun successors(state: State, rules: Rules): List<Pair<String, State>> = buildList {
        for (index in 0..1) {
            val side = state.sides[index]
            val other = state.sides[1 - index]
            val name = USERS[index].userName
            for ((action, next) in actions(state, index, rules)) add("$name: $action" to next)
            if (side.inbox.isNotEmpty()) add("$name: handle ${side.inbox.first()}" to state.with(index, side.handle(index)))
            val answer = side.answer
            if (answer != null) {
                add("$name: answer $answer" to state.with(index, side.receive(answer)))
                add("$name: lost $answer" to state.with(index, side.copy(answer = null)))
            } else if (side.outbox.isNotEmpty()) {
                val message = side.outbox.first()
                if (message.kind == Kind.CONFIRM) {
                    // The confirmation first handles the waiting messages.
                    var receiver = other
                    while (receiver.inbox.isNotEmpty()) receiver = receiver.handle(1 - index)
                    val result = receiver.records.receiveConfirm(message.id, message.superseded, KEY, "x", NOW)
                    val confirmed = result as? ConfirmResult.Active
                    val next = state.with(1 - index, receiver.store(confirmed?.rows.orEmpty()))
                    add("$name -> $message" to next.with(index, side.copy(answer = Answer(message, confirmed?.id))))
                } else if (other.inbox.size < MAX_INBOX) {
                    // A repeated message arrives as many times as the answer gets lost.
                    val next = state.with(1 - index, other.copy(inbox = other.inbox + message))
                    add("$name -> $message" to next.with(index, side.copy(answer = Answer(message, commonId = null))))
                }
            }
            read(state, index)?.let { add("$name: read" to it) }
        }
    }

    /** The user visits the other one, and this can activate the record of the owner. */
    private fun read(state: State, index: Int): State? {
        val mine = state.sides[index].main?.takeIf { it.state == FriendshipState.ACTIVE } ?: return null
        var owner = state.sides[1 - index]
        while (owner.inbox.isNotEmpty()) owner = owner.handle(1 - index)
        val read = owner.records.receiveRead(mine.friendshipId, KEY, isPaused = false)
        if (read.result is ReadResult.Allowed) {
            assertTrue(owner.wants, "The owner didn't agree, or ended the friendship")
            val id = read.result.record
            for (side in listOf(owner, state.sides[index])) assertTrue(side.agreed.any(id::matches), "One user never agreed to this friendship")
        }
        return if (read.rows.isEmpty()) null else state.with(1 - index, owner.store(read.rows))
    }

    private fun Side.receive(answer: Answer): Side {
        val message = answer.message
        // The user removed the message in this time, so its answer has no effect.
        if (message !in outbox) return copy(answer = null)
        val next = copy(answer = null, outbox = outbox - message)
        if (message.kind != Kind.CONFIRM) return next
        return next.store(records.receiveConfirmAnswer(message.id, message.superseded, answer.commonId, NOW))
    }

    /** Both sides have the same view, or one side waits in a state that the design has. */
    private fun name(state: State): String? {
        val (a, b) = state.sides
        val first = a.main
        val second = b.main
        val states = listOf(first, second).map { it?.state }.sortedBy { it?.ordinal ?: -1 }
        val isEqual = when (states) {
            listOf(null, null) -> true
            listOf(FriendshipState.SENT, FriendshipState.RECEIVED) -> first!!.friendshipId == second!!.friendshipId
            listOf(FriendshipState.ACTIVE, FriendshipState.ACTIVE) ->
                first!!.friendshipId == second!!.friendshipId && first.supersededId == second.supersededId

            // P-046: the sender waits, and doesn't know why nothing happens.
            listOf(FriendshipState.SENT, FriendshipState.DECLINED) -> first!!.friendshipId == second!!.friendshipId
            listOf(null, FriendshipState.DECLINED) -> listOfNotNull(first, second).single().isCanceled
            else -> false
        }
        val hasLetter = a.records.waiting != null || b.records.waiting != null
        if (isEqual && !hasLetter) return null
        return states.joinToString("/") { it?.name ?: "-" } + if (hasLetter) " + letter" else ""
    }

    private class Result(val states: Int, val unequal: Map<String, List<String>>, val examples: Map<String, State>)

    /** The state in few bytes. Each ID has one digit. */
    private fun State.key(): String = buildString {
        fun id(id: Uuid?) = append(id?.toString()?.last() ?: '-')
        fun record(record: Friendship?) {
            append(record?.state?.ordinal ?: '-')
            id(record?.friendshipId)
            id(record?.supersededId)
            append(if (record?.isCanceled == true) 'c' else '-')
        }
        fun message(message: Message) {
            append(message.kind.ordinal)
            id(message.id)
            id(message.superseded)
            append(if (message.hasInvite) 'i' else '-')
        }
        for (side in sides) {
            record(side.records.main)
            record(side.records.waiting)
            side.seen.map { it.toString().last() }.sorted().forEach(::append)
            append('/')
            side.inbox.forEach(::message)
            append('/')
            side.outbox.forEach(::message)
            append('/')
            side.answer?.let {
                message(it.message)
                id(it.commonId)
            }
            append(side.sent).append(side.isBlocking).append(side.hasInvite).append(side.wants)
            side.agreed.map { it.toString().last() }.sorted().forEach(::append)
            append('|')
        }
    }

    /** 128 bits of a hash, so two states never have the same one in practice. */
    private data class Hash(val first: Long, val second: Long)

    private val digest = java.security.MessageDigest.getInstance("SHA-256")

    private fun State.hash(): Hash = java.nio.ByteBuffer.wrap(digest.digest(key().encodeToByteArray())).let { Hash(it.long, it.long) }

    /** @property number the position in the list of [successors] of the state before */
    private class Origin(val before: Origin?, val number: Int)

    private fun explore(rules: Rules, start: State = START): Result {
        val known = hashSetOf(start.hash())
        val queue = ArrayDeque(listOf(start to Origin(null, 0)))
        val unequal = linkedMapOf<String, List<String>>()
        val examples = linkedMapOf<String, State>()
        fun path(origin: Origin): List<String> {
            var state = start
            return generateSequence(origin) { it.before }.toList().asReversed().drop(1).map {
                val (step, next) = successors(state, rules)[it.number]
                state = next
                step
            }
        }
        while (queue.isNotEmpty()) {
            val (state, origin) = queue.removeFirst()
            for (side in state.sides) if (side.main?.isFriend == true) {
                assertTrue(side.wants, "A friend without the agreement of the user: ${path(origin)}")
            }
            if (state.isQuiet) name(state)?.let {
                if (it !in unequal) {
                    unequal[it] = path(origin)
                    examples[it] = state
                }
            }
            val next = try {
                successors(state, rules)
            } catch (e: AssertionError) {
                throw AssertionError("${e.message}: ${path(origin).joinToString("\n")}", e)
            }
            next.forEachIndexed { number, (_, following) ->
                if (known.add(following.hash())) queue += following to Origin(origin, number)
            }
            check(known.size < MAX_STATES) { "Too many states" }
        }
        println("${known.size} states for ${rules.actions}, ${rules.requests} requests, invites: ${rules.hasInvites}. Unequal: ${unequal.keys}")
        return Result(known.size, unequal, examples)
    }

    @Test
    fun recordsBecomeEqualWithoutAnEnd() {
        for (hasInvites in listOf(false, true)) {
            val rules = Rules(requests = listOf(2, 2), setOf("send", "send with invite", "accept"), hasInvites)
            val result = explore(rules, if (hasInvites) START_WITH_INVITES else START)
            assertEquals(emptyMap(), result.unequal)
        }
    }

    /** After a decline, only the sender waits. */
    @Test
    fun declinesKeepTheRecordsEqual() {
        val result = explore(Rules(requests = listOf(1, 1), setOf("send", "accept", "decline")))
        assertEquals(emptyMap(), result.unequal)
    }

    @Test
    fun unequalEndStatesAreKnownAndRecoverable() {
        val results = listOf(
            explore(Rules(requests = listOf(2, 1), setOf("send", "accept", "end"))),
            explore(Rules(requests = listOf(2, 1), setOf("send", "accept", "decline", "end"))),
            explore(Rules(requests = listOf(1, 1), setOf("send", "send with invite", "accept", "end", "decline"), hasInvites = true), START_WITH_INVITES),
            explore(Rules(requests = listOf(1, 1), setOf("send", "accept", "end", "expire", "block", "unblock"))),
        )
        val found = results.map { it.unequal.keys }
        val paths = results.first().unequal.map { (name, path) -> "$name: ${path.joinToString(" ; ")}" }
        assertEquals(KNOWN, found, paths.joinToString("\n"))
        for ((name, state) in results.flatMap { it.examples.entries }.map { it.key to it.value }) checkRecovery(name, state)
    }

    /** Both users remove everything, and one of them adds the other again. */
    private fun checkRecovery(name: String, state: State) {
        val cleared = state.sides.map { side ->
            val end = side.main?.takeIf { it.needsEndMessage }?.let { side.endByUser() }
                ?: side.store(side.records.all.map { it.end(NOW) }.asReversed())
            // A letter that waited is a request now.
            end.store(end.records.all.map { it.end(NOW) }).copy(isBlocking = false, sent = 0)
        }
        val quiet = drain(State(cleared.map { it.copy(sent = 2) }))
        val sent = drain(quiet.with(0, quiet.sides[0].send(0, withInvite = false)))
        val request = sent.sides[1].records.main
        assertEquals(FriendshipState.RECEIVED, request?.state, name)
        val end = drain(sent.with(1, sent.sides[1].accept(checkNotNull(request))))
        assertEquals(listOf<FriendshipState?>(FriendshipState.ACTIVE, FriendshipState.ACTIVE), end.sides.map { it.main?.state }, name)
        assertEquals(null, name(end))
    }

    /** All messages arrive. */
    private fun drain(state: State): State {
        var current = state
        while (true) {
            current = successors(current, Rules(listOf(0, 0), emptySet())).firstOrNull { "lost" !in it.first && "read" !in it.first }?.second ?: return current
        }
    }

    private companion object {
        val NOW = Instant.parse("2026-12-22T10:00:00Z")
        val KEY = InstanceKey.generate().publicKey
        val MAIN = Uuid.parse("00000000-0000-0000-0000-000000000011")
        val WAITING = Uuid.parse("00000000-0000-0000-0000-000000000012")
        val USERS = listOf("ann", "kim").map { LocalAccount(Uuid.random(), it, it) }
        val ADDRESSES = listOf(FriendAddress("ann", "a.example"), FriendAddress("kim", "b.example"))

        /** The order of the IDs matters for two requests that cross. The third one is for the recovery. */
        val IDS = listOf(listOf(1, 4, 5), listOf(2, 3, 6)).map { ids -> ids.map { Uuid.parse("00000000-0000-0000-0000-00000000000$it") } }
        val START = State(List(2) { Side() })
        val START_WITH_INVITES = State(List(2) { Side(hasInvite = true) })
        const val MAX_INBOX = 2
        const val MAX_STATES = 1_500_000

        /** "What remains" in `docs/federation.md`. A new entry is a change of the design. */
        val KNOWN = listOf(
            // The letter of a request that the sender canceled. An acceptance gets NOT_FOUND, and the letter disappears.
            setOf("-/RECEIVED"),
            // DECLINED isn't visible, and it ends after 30 days.
            setOf("-/RECEIVED", "-/DECLINED", "DECLINED/DECLINED", "RECEIVED/DECLINED"),
            setOf("-/RECEIVED", "-/DECLINED", "DECLINED/DECLINED"),
            // P-046: the sender doesn't learn about a block. ACTIVE on one side needs an expiry during the confirmation, and its
            // visit shows "not available".
            setOf("-/RECEIVED", "-/SENT", "-/ACTIVE", "RECEIVED/RECEIVED", "SENT/ACTIVE + letter", "-/ACTIVE + letter"),
        )
    }
}
