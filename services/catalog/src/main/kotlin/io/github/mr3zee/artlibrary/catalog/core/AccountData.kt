package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.catalog.storage.AccountDataRepository
import java.util.UUID
import kotlin.time.Clock
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours

/** The deletion of the data of an account. `catalog.proto` has the rules. */
internal class AccountData(private val repository: AccountDataRepository, private val clock: Clock = Clock.System) {
    suspend fun manualRecords(accountId: String): List<UUID> {
        checkAccount(accountId)
        return repository.manualRecords(accountId)
    }

    suspend fun delete(accountId: String, keptRecords: List<String>) {
        checkAccount(accountId)
        repository.deleteRecords(accountId, keptRecords.mapNotNullTo(mutableSetOf(), ::parseUuid), clock.now())
        do {
            val hasMore = repository.deleteCovers(accountId)
        } while (hasMore)
    }

    /** Forgets the deleted accounts until the coroutine ends. */
    suspend fun cleanUp() = WorkLoop("The removal of the deleted accounts").run {
        repository.forgetDeletedUntil(clock.now() - MEMORY)
        CLEANUP_INTERVAL
    }

    private companion object {
        /** Much longer than a call can take. */
        val MEMORY = 1.days
        val CLEANUP_INTERVAL = 1.hours
    }
}
