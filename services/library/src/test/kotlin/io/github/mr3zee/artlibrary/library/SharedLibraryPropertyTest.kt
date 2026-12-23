package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.SharedLibrary
import java.security.MessageDigest
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import kotlinx.io.bytestring.ByteString
import org.junit.jupiter.api.AfterAll

/** The rules of "Hidden data" in `docs/federation.md`, on random libraries. A failure shows the seed. */
class SharedLibraryPropertyTest {
    companion object {
        private val server = TestServer()

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    private class Owner(val calls: AccountCalls, val sharing: SharingCalls, val random: Random) {
        val actions = RandomOwner(random, calls, sharing)
    }

    private suspend fun owner(name: String, seed: Int): Owner {
        val account = server.register("$name$seed").account.id
        return Owner(AccountCalls(server.library, account), SharingCalls(server.sharing, account), Random(seed))
    }

    private fun SharedLibrary.hash() =
        ByteString(MessageDigest.getInstance("SHA-256").digest(toBytes()).copyOf(16))

    @Test
    fun answerWithHiddenItemsEqualsAnswerAfterTheirDelete() = runBlocking {
        var hiddenItems = 0
        for (seed in 1..25) with(owner("delete", seed)) {
            repeat(60) { actions.act() }
            for (item in calls.get().items) if (random.nextInt(4) == 0) sharing.setHidden(item.id)
            val withHidden = sharing.visit()
            val hidden = calls.get().items.filter { it.hidden }.map { it.id }.shuffled(random)
            hiddenItems += hidden.size

            for (id in hidden) calls.removeItem(id)
            val afterDelete = sharing.visit()
            assertContentEquals(afterDelete.library.toBytes(), withHidden.library.toBytes(), "seed $seed")
            assertEquals(afterDelete.version, withHidden.version, "seed $seed")
            // The hash covers the bytes that the service sent.
            assertEquals(withHidden.library.hash(), withHidden.version, "seed $seed")
        }
        assertTrue(hiddenItems > 50, "$hiddenItems")
    }

    @Test
    fun versionChangesExactlyWhenTheVisibleLibraryChanges() = runBlocking {
        val counts = mutableMapOf<Pair<String, Boolean>, Int>()
        for (seed in 1..10) with(owner("version", seed)) {
            val seen = mutableMapOf<ByteString, SharedLibrary>()
            var before = sharing.visit()
            repeat(100) { step ->
                val (action, isSharing) = actions.act()
                val message = "seed $seed, step $step, $action"
                val after = sharing.visit()
                val expected = calls.get().visible("Name", sharing.settings().switches)
                assertEquals(expected, after.library, message)
                assertEquals(before.library == after.library, before.version == after.version, message)
                assertEquals(after.library, seen.getOrPut(after.version) { after.library }, message)
                assertEquals(before.sharingCounter + (if (isSharing) 1 else 0), after.sharingCounter, message)
                counts.merge(action to (before.version == after.version), 1, Int::plus)
                before = after
            }
            assertEquals(seen.size, seen.values.map { it.hash() }.toSet().size)
        }
        println("Changes by the action and by \"the friend sees no difference\": ${counts.toSortedMap(compareBy { "$it" })}")
        for (action in listOf("add", "move", "hide", "switch", "remove", "read")) {
            assertTrue(action to false in counts, action)
        }
        for (action in listOf("move", "hide", "switch", "remove", "read")) assertTrue(action to true in counts, action)
    }
}
