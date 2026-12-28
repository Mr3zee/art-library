package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.library.v1.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.library.v1.GetOpenedLettersRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode

class OpenedLettersTest {
    private val clock = TestClock()

    private fun test(block: suspend TestServer.() -> Unit) = TestServer(clock = clock).use { runBlocking { it.block() } }

    private suspend fun TestServer.all(account: String): List<String> =
        accounts.getOpenedLetters(GetOpenedLettersRequest { accountId = account }).letterIds

    private suspend fun TestServer.change(account: String, opened: List<String> = emptyList(), gone: List<String> = emptyList()): List<String> {
        clock.advance(1.seconds)
        return accounts.changeOpenedLetters(ChangeOpenedLettersRequest {
            accountId = account
            this.opened = opened
            this.gone = gone
        }).letterIds
    }

    @Test
    fun keepsTheOpenedLettersUntilTheyAreGone() = test {
        val ann = register("ann").account.id
        assertEquals(emptyList(), all(ann))
        assertEquals(listOf("a"), change(ann, listOf("a", "a")))
        assertEquals(listOf("b", "a"), change(ann, listOf("b")))
        // The time of the first opening counts.
        assertEquals(listOf("b", "a"), change(ann, listOf("a")))
        assertEquals(listOf("c", "b"), change(ann, listOf("c"), listOf("a", "unknown")))
        assertEquals(listOf("c", "b"), all(ann))
        assertEquals(listOf("c", "b"), change(ann))
    }

    @Test
    fun theOldestOneGoesAwayFirst() = test {
        val ann = register("ann").account.id
        change(ann, listOf("oldest"))
        for (ids in List(998) { "letter-$it" }.chunked(100)) change(ann, ids)
        assertEquals(1000, change(ann, listOf("last")).size)
        val ids = change(ann, listOf("one-more"))
        assertEquals(1000, ids.size)
        assertEquals(listOf("one-more", "last"), ids.take(2))
        assertEquals(false, "oldest" in ids)
        assertEquals(ids, all(ann))
    }

    @Test
    fun refusesWrongIds() = test {
        val ann = register("ann").account.id
        change(ann, listOf("a"))
        val cases = listOf(
            listOf("a b") to RefusalReason.WRONG_FORMAT,
            listOf("a".repeat(101)) to RefusalReason.TOO_LONG,
            List(101) { "letter-$it" } to RefusalReason.OUT_OF_RANGE,
        )
        for ((ids, reason) in cases) {
            assertRefusal(GrpcStatusCode.INVALID_ARGUMENT, reason) { change(ann, opened = ids) }
            assertRefusal(GrpcStatusCode.INVALID_ARGUMENT, reason) { change(ann, listOf("b"), gone = ids) }
        }
        assertEquals(listOf("a"), all(ann))
        for (account in listOf("x", "00000000-0000-0000-0000-000000000000")) {
            assertStatus(GrpcStatusCode.NOT_FOUND) { all(account) }
            assertStatus(GrpcStatusCode.NOT_FOUND) { change(account, listOf("a")) }
        }
    }

    @Test
    fun twoDevicesAtTheSameTimeLoseNothing() = test {
        val ann = register("ann").account.id
        inParallel(8) { change(ann, listOf("letter-$it")) }
        assertEquals(List(8) { "letter-$it" }.toSet(), all(ann).toSet())
    }
}
