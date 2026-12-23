package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.uuid.Uuid
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.runBlocking
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusException

/**
 * P-046 for random walks. A hostile instance sends the same calls to two worlds. In the first world, a user has the name "victim" and does
 * anything except agree to a friendship. In the second world, nobody has the name. Everything that the hostile instance sees must be equal.
 *
 * A second user, the ally, is a friend of the attacker in both worlds, so reads can succeed.
 */
class SecrecyExplorationTest {
    private enum class Step {
        REQUEST_VICTIM, REQUEST_ALLY, END_VICTIM, END_ALLY, CONFIRM_VICTIM, READ, READ_PAGE, READ_COVER, READ_COVER_OF_VICTIM,
        NEW_KEY, VICTIM_DECLINES, VICTIM_BLOCKS, VICTIM_UNBLOCKS, VICTIM_IS_DISABLED, VICTIM_IS_ENABLED,
        VICTIM_IS_OFF, VICTIM_IS_ON, ALLY_ACCEPTS, ALLY_REMOVES,
        WAIT_MINUTES, WAIT_HOURS, CLEAN_UP, RUN_JOBS,
    }

    /** @property id one of few IDs, so that they meet */
    private class Move(val step: Step, val id: Uuid, val hours: Int)

    private class World(val app: TestFederation, val hasVictim: Boolean)

    private suspend fun World.walk(seed: Int, moves: List<Move>, newKeys: List<InstanceKey>): List<String> {
        val name = "evil$seed.example"
        val ally = app.person("ally$seed")
        val victim = if (hasVictim) app.person("victim$seed") else null
        val shown = FakeBook()
        ally.owner.setBooks { listOf(shown, FakeBook(isHidden = true), FakeBook()) }
        app.library.maxItemsOfPart = 1
        val bookOfVictim = FakeBook()
        victim?.owner?.setBooks { listOf(bookOfVictim) }
        val eve = Stranger(app, name, newKeys.first())
        app.network.documents[name] = { loaded(documentOf(name, eve.key))() }
        val keys = newKeys.drop(1).iterator()

        /** The part of the guard that a stranger sees. */
        suspend fun call(action: suspend () -> Any?): String {
            if (app.contact.peers.key(domain(name), eve.key.publicKey.id) == null) {
                eve.introduce()
                return "UNAUTHENTICATED"
            }
            return action().toString()
        }

        suspend fun tryUser(action: suspend () -> Unit) {
            try {
                action()
            } catch (_: GrpcStatusException) {
                // The user has nothing to accept or to remove.
            }
        }

        suspend fun disable(isEnabled: Boolean) {
            val id = victim?.owner?.id ?: return
            app.settings.setAccountFederation(SetAccountFederationRequest { accountId = id; enabled = isEnabled })
        }

        // Before the first read, this is a wrong token.
        var token = ByteString(1)
        return moves.map { move ->
            val seen: Any? = when (move.step) {
                Step.REQUEST_VICTIM -> call { eve.request("victim$seed", move.id) }
                Step.REQUEST_ALLY -> call { eve.request(ally.name, move.id) }
                Step.END_VICTIM -> call { eve.end("victim$seed", move.id) }
                Step.END_ALLY -> call { eve.end(ally.name, move.id) }
                Step.CONFIRM_VICTIM -> call { eve.confirm("victim$seed", move.id) }
                Step.READ -> call {
                    eve.outcome(eve.library(move.id).onEach { message ->
                        val start = (message.part as? ReadSharedLibraryResponse.Part.Start)?.value
                        if (start != null && start.presence.hasNextPageToken) token = start.nextPageToken
                    })
                }

                Step.READ_PAGE -> call { eve.outcome(eve.library(move.id, token = token)) }
                Step.READ_COVER -> call { eve.outcome(eve.cover(move.id, shown.id)) }
                Step.READ_COVER_OF_VICTIM -> call { eve.outcome(eve.cover(move.id, bookOfVictim.id)) }
                Step.NEW_KEY -> if (keys.hasNext()) eve.key = keys.next() else null
                Step.VICTIM_DECLINES -> tryUser { victim?.view()?.letters?.forEach { victim.decline(it.id) } }
                Step.VICTIM_BLOCKS -> tryUser { victim?.block("eve@$name") }
                Step.VICTIM_UNBLOCKS -> tryUser { victim?.unblockAll() }
                Step.VICTIM_IS_DISABLED -> disable(isEnabled = false)
                Step.VICTIM_IS_ENABLED -> disable(isEnabled = true)
                Step.VICTIM_IS_OFF -> victim?.owner?.isOff = true
                Step.VICTIM_IS_ON -> victim?.owner?.isOff = false
                Step.ALLY_ACCEPTS -> tryUser {
                    ally.view().letters.lastOrNull()?.let { ally.accept(it.id, it.newLock.offeredKeyId.takeIf { _ -> it.presence.hasNewLock }) }
                }

                Step.ALLY_REMOVES -> tryUser { ally.view().friends.forEach { ally.remove(it.id) } }
                Step.WAIT_MINUTES -> app.clock.advance(6.minutes)
                Step.WAIT_HOURS -> app.clock.advance(move.hours.hours)
                Step.CLEAN_UP -> app.server.friends.cleanUp()
                Step.RUN_JOBS -> app.contact.messages.handleInbox().also { app.contact.delivery.run() }
            }
            // The other instance sees each load of its document and each call.
            val loads = app.network.loads.count { it.second == name }
            val calls = app.network.calls.count { it.to == name }
            "${move.step} ${move.id.toString().take(4)}: ${seen.takeIf { it is String }}, loads: $loads, calls: $calls"
        }
    }

    @Test
    fun aStrangerSeesTheSameWithAndWithoutTheUser() {
        val worlds = listOf(true, false).map { World(TestFederation("b.example"), it) }
        try {
            var allowed = 0
            var laterPages = 0
            for (seed in 1..WALKS) {
                val random = Random(seed)
                val ids = List(3) { Uuid.random() }
                val moves = FIRST_STEPS.map { Move(it, ids[0], 1) } +
                    List(STEPS) { Move(STEPS_OF_WALK.random(random), ids.random(random), random.nextInt(1, 40)) }
                val keys = List(3) { InstanceKey.generate() }
                val (with, without) = runBlocking { worlds.map { it.walk(seed, moves, keys) } }
                val same = with.zip(without).takeWhile { it.first == it.second }.size
                assertEquals(with, without, "Seed $seed, step $same:\n" + with.zip(without).take(same + 1).joinToString("\n"))
                allowed += with.count { it.startsWith("READ ") && "2 messages, loads" in it }
                laterPages += with.count { it.startsWith("READ_PAGE ") && "2 messages, loads" in it }
            }
            println("Allowed reads: $allowed, later pages: $laterPages")
            assertTrue(laterPages > WALKS / 5, "$laterPages")
            assertTrue(allowed > WALKS / 2, "$allowed")
        } finally {
            worlds.forEach { it.app.close() }
        }
    }

    private companion object {
        const val WALKS = 30
        const val STEPS = 50

        /** The ally is a friend from the start. */
        val FIRST_STEPS = listOf(Step.REQUEST_ALLY, Step.REQUEST_ALLY, Step.RUN_JOBS, Step.ALLY_ACCEPTS)

        /** A new key ends the reads for a long time, so it is rare. */
        val STEPS_OF_WALK = List(3) { Step.entries - Step.NEW_KEY - Step.ALLY_REMOVES - Step.REQUEST_ALLY }.flatten() + Step.entries +
            List(12) { Step.READ } + List(8) { Step.READ_PAGE } + List(3) { Step.READ_COVER } + List(6) { Step.REQUEST_VICTIM } + List(3) { Step.ALLY_ACCEPTS } + List(4) { Step.RUN_JOBS }
    }
}
