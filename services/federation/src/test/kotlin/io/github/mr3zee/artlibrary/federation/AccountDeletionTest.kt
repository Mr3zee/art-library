package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.tablesWith
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.library.v1.AccountDeletion
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.uuid.Uuid
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.rpc.grpc.GrpcStatusCode

/** `library` deleted an account, and this service completes the deletion. */
class AccountDeletionTest {
    private fun test(domain: String? = null, test: suspend TestFederation.() -> Unit) =
        TestFederation(domain, hasJobs = false).use { runBlocking { it.test() } }

    private suspend fun TestFederation.delete(person: Person) {
        library.delete(person.owner)
        server.deletions.run()
    }

    private fun TestFederation.failOn(event: String, table: String, condition: String = "true") = execute(
        """
        CREATE FUNCTION crash() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''crash''; END';
        CREATE TRIGGER crash BEFORE $event ON "$table" FOR EACH ROW WHEN ($condition) EXECUTE FUNCTION crash();
        """,
    )

    /** Everything that an account can have with other users of this instance. */
    private suspend fun TestFederation.personWithEverything(): Pair<Person, Map<String, Person>> {
        val zed = person("canary")
        val names = listOf("friend", "asked", "asking", "declined", "declining", "blocked", "blocking", "guest", "host")
        val others = names.associateWith { person(it) }
        fun other(name: String) = others.getValue(name)
        befriend(zed, other("friend"))
        zed.send("asked")
        other("asking").send("canary")
        other("declined").send("canary")
        zed.declineFrom("declined")
        zed.send("declining")
        other("declining").declineFrom("canary")
        zed.block("blocked")
        other("blocking").block("canary")
        other("guest").send("canary", zed.invite())
        zed.send("host", other("host").invite())
        zed.invite()
        return zed to others
    }

    @Test
    fun otherUsersSeeAnEndedFriendshipAndNoMore() = test {
        val (zed, others) = personWithEverything()
        val nobody = person("sender").also { it.send("unknown") }.view().sentRequests.single()
        assertEquals(1, others.getValue("host").view().letters.size)
        delete(zed)

        for ((name, person) in others) {
            val view = person.view()
            assertEquals(0, view.friends.size + view.letters.size, name)
            assertEquals(if (name == "blocking") 1 else 0, view.blocks.size, name)
            assertEquals(if (name in listOf("asking", "declined")) listOf(nobody.state) else emptyList(), view.sentRequests.map { it.state }, name)
        }
        // Nothing has the ID. The name is only in the requests and in the block that belong to other users.
        assertEquals(listOf("deleted_account"), database.tablesWith(zed.owner.id))
        assertEquals(listOf("friendship", "user_block"), database.tablesWith("canary"))
        assertEquals(listOf("SENT", "SENT"), select("SELECT state FROM friendship WHERE friend_user_name = 'canary'") { it.getString(1) })
        assertEquals(emptyList(), library.deletions)

        // A cancel works as for each other name, and the name gets no new effect.
        others.getValue("asking").cancelTo("canary")
        others.getValue("friend").send("canary")
        assertEquals(1, others.getValue("friend").view().sentRequests.size)

        clock.advance(25.hours)
        server.friends.cleanUp()
        assertEquals(emptyList(), database.tablesWith(zed.owner.id))
    }

    /** Everything that each other user sees after the end, and after the next steps that show a difference. */
    private suspend fun answersAfter(end: suspend TestFederation.(zed: Person) -> Unit): Map<String, List<String>> {
        TestFederation(hasJobs = false).use { app ->
            val (zed, others) = app.personWithEverything()
            val friendIds = others.mapValues { (_, person) -> person.view().friends.singleOrNull()?.id }
            app.end(zed)
            val answers = others.mapValues { (_, person) -> mutableListOf(person.view().toString()) }
            for ((name, person) in others) answers.getValue(name) += buildList {
                friendIds[name]?.let { id ->
                    add(person.visit(id).closed().toString())
                    add(assertStatus(GrpcStatusCode.NOT_FOUND) { person.remove(id) }.toString())
                }
                if (name != "blocking") add(person.send("canary").toString())
            }
            app.clock.advance(31.days)
            app.server.friends.cleanUp()
            for ((name, person) in others) answers.getValue(name) += person.view().toString()
            return answers.mapValues { it.value.withoutRandomValues() }
        }
    }

    /** The IDs keep their order, and the end of an invite code is random. */
    private fun List<String>.withoutRandomValues(): List<String> {
        val ids = mutableMapOf<String, String>()
        return map { text ->
            text.replace(Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")) { ids.getOrPut(it.value) { "id${ids.size}" } }
                .replace(Regex("hint=[^,]*"), "hint")
        }
    }

    @Test
    fun aDeletionLooksLikeTheEndOfEachFriendship() = runBlocking {
        val afterRemoval = answersAfter { zed ->
            for (name in listOf("friend", "guest", "host")) zed.removeFriend(name)
            for (name in listOf("asked", "declining")) zed.cancelTo(name)
        }
        val afterDeletion = answersAfter { delete(it) }
        for ((name, answers) in afterRemoval) assertEquals(answers, afterDeletion[name], name)
    }

    @Test
    fun theCatalogKeepsOnlyWhatOtherAccountsUse() = test {
        val ann = person("ann")
        val used = Uuid.random().toString()
        catalog.manualEditions[ann.owner.id] = listOf(Uuid.random().toString(), used)
        library.usedRecords += used
        delete(ann)
        assertEquals(listOf(ann.owner.id to listOf(used)), catalog.deletedAccounts.toList())
    }

    @Test
    fun oneDeletionThatFailsDoesNotStopTheNextOne() = test {
        library.deletions += AccountDeletion { accountId = "wrong"; userName = "wrong" }
        delete(person("ann"))
        assertEquals(listOf("wrong"), library.deletions.map { it.accountId })
    }

    /** The service stops in each part of the work. The next run completes it. */
    @Test
    fun completesAfterACrashInEachStep() {
        class Step(val name: String, val stop: TestFederation.() -> Unit, val repair: TestFederation.() -> Unit = { execute("DROP FUNCTION crash CASCADE") })
        val steps = listOf(
            Step("the account is unusable", { failOn("INSERT", "deleted_account") }),
            Step("the first friend", { failOn("UPDATE", "friendship") }),
            Step("a later friend", { failOn("UPDATE", "friendship", "OLD.friend_user_name = 'asked'") }),
            Step("the rest of the data", { failOn("DELETE", "user_block") }),
            Step("the catalog", { catalog.failsToDelete = true }, { catalog.failsToDelete = false }),
            Step("the imports", { imports.failsToDelete = true }, { imports.failsToDelete = false }),
            Step("the record in library", { library.failsToFinish = true }, { library.failsToFinish = false }),
        )
        for (step in steps) test {
            val name = step.name
            val (zed, others) = personWithEverything()
            step.stop(this)
            delete(zed)
            assertEquals(1, library.deletions.size, name)
            assertStatus(GrpcStatusCode.NOT_FOUND) { zed.view() }
            for (friend in others.getValue("friend").view().friends) {
                assertEquals(RoomClosedReason.NOT_FRIENDS, others.getValue("friend").visit(friend.id).closed(), name)
            }
            step.repair(this)
            repeat(2) { server.deletions.run() }
            assertEquals(emptyList(), library.deletions, name)
            assertEquals(listOf("deleted_account"), database.tablesWith(zed.owner.id), name)
            assertEquals(1, catalog.deletedAccounts.map { it.first }.toSet().size, name)
            assertEquals(setOf(zed.owner.id), imports.deletedAccounts.toSet(), name)
            assertEquals(0, others.getValue("friend").view().friends.size, name)
        }
    }

    /** `library` still knows the account here, as in a call that found it before the deletion. */
    @Test
    fun callsDuringTheDeletionLeaveNothing() = test {
        val bob = person("bob")
        val cat = person("cat")
        repeat(10) { round ->
            val zed = person("canary$round")
            cat.send(zed.name)
            val calls = listOf<suspend () -> Unit>(
                { zed.send("bob") }, { zed.invite() }, { zed.block("dan") }, { zed.acceptFrom("cat") }, { bob.send(zed.name) },
                { server.friends.deleteAccount(Uuid.parse(zed.owner.id), zed.name) }, { zed.invite() }, { zed.block("eve") },
            )
            withContext(Dispatchers.IO) { calls.map { async { runCatching { it() } } }.awaitAll() }
            assertEquals(listOf("deleted_account"), database.tablesWith(zed.owner.id))
            assertStatus(GrpcStatusCode.NOT_FOUND) { zed.invite() }
            assertStatus(GrpcStatusCode.NOT_FOUND) { zed.block("dan") }
            bob.send(zed.name)
            assertEquals(listOf("deleted_account"), database.tablesWith(zed.owner.id))
            for (person in listOf(bob, cat)) assertTrue(person.view().friends.none { it.address.userName == zed.name })
        }
    }

    // Other instances.

    @Test
    fun aFriendOnAnotherInstanceSeesAnEndedFriendship() = twoInstances {
        befriend()
        val friend = ann.friendId("kim")
        b.library.delete(kim.owner)
        // Before the message arrives, a visit doesn't work already.
        assertEquals(RoomClosedReason.NOT_FRIENDS, ann.visit(friend).closed())
        b.server.deletions.run()
        settle()
        assertEquals(0, ann.view().friends.size + ann.view().letters.size)
        // The message is on its way, so its record has no use any more.
        assertEquals(emptyList(), b.database.tablesWith("ann"))
        assertEquals(emptyList(), b.database.tablesWith("kim"))
        assertEquals(listOf("deleted_account"), b.database.tablesWith(kim.owner.id))
        // The pin was only for this friendship.
        clock.advance(32.days)
        b.server.friends.cleanUp()
        assertEquals(0, b.select("SELECT count(*) FROM peer") { it.getInt(1) }.single())
    }

    @Test
    fun theEndWaitsForAnInstanceThatIsOffline() = twoInstances {
        befriend()
        val lee = b.person("lee")
        network.offline += "a.example"
        kim.send("zoe@a.example")
        b.library.delete(kim.owner)
        b.server.deletions.run()
        assertEquals(listOf("END", "END"), b.outbox())
        settle()
        // Longer than the service remembers the account.
        clock.advance(3.days)
        b.server.friends.cleanUp()
        assertEquals(1, ann.view().friends.size)
        network.offline.clear()
        clock.advance(7.hours)
        settle()
        assertEquals(0, ann.view().friends.size)
        assertEquals(emptyList(), b.outbox())
        assertEquals(emptyList(), b.database.tablesWith("kim"))
        assertEquals(emptyList(), b.database.tablesWith(kim.owner.id))
        lee.send("ann@a.example")
        settle()
        assertEquals(1, ann.view().letters.size)
    }

    /** The sender of a request must not learn that the name had an account (P-046). */
    @Test
    fun aRequestThatWaitsGetsNoMessage() = twoInstances {
        ann.send("kim@b.example")
        settle()
        assertEquals(1, kim.view().letters.size)
        network.calls.clear()
        b.library.delete(kim.owner)
        b.server.deletions.run()
        settle()
        assertTrue(network.calls.none { it.from == "b.example" && it.request != null })
        assertEquals(1, ann.view().sentRequests.size)
        assertEquals(emptyList(), b.database.tablesWith("kim").filter { it != "seen_request" })
        // A later request is one to an unknown name.
        ann.cancelTo("kim")
        ann.send("kim@b.example")
        settle()
        assertEquals(1, ann.view().sentRequests.size)
        assertNull(ann.view().friends.firstOrNull())
    }
}
