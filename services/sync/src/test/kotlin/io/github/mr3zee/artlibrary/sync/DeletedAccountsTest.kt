package io.github.mr3zee.artlibrary.sync

import kotlin.test.Test
import kotlin.test.assertFailsWith
import kotlin.time.Clock
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.uuid.Uuid
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

class DeletedAccountsTest {
    private val store = InMemoryImportStore()

    private suspend fun isForgotten(account: Uuid): Boolean = try {
        store.change(account, SourceKind.GOODREADS) { it }
        true
    } catch (_: NoAccountException) {
        false
    }

    @Test
    fun forgetsADeletedAccountAfterADay() = runBlocking {
        val now = Clock.System.now()
        val (old, new) = List(2) { Uuid.random() }
        store.deleteAccount(old, now - 25.hours)
        store.deleteAccount(new, now - 23.hours)
        DeletedAccounts(store, Clock.System).use {
            withTimeout(30.seconds) { while (!isForgotten(old)) delay(20.milliseconds) }
            assertFailsWith<NoAccountException> { store.change(new, SourceKind.GOODREADS) { it } }
        }
        Unit
    }
}
