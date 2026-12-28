package io.github.mr3zee.artlibrary.library.account

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.domain.LetterLimits
import io.github.mr3zee.artlibrary.domain.validateLetterIds
import io.github.mr3zee.artlibrary.library.AccountTable
import io.github.mr3zee.artlibrary.library.OpenedLetterTable
import io.github.mr3zee.artlibrary.library.accountNotFound
import io.github.mr3zee.artlibrary.library.findAccount
import io.github.mr3zee.artlibrary.library.lockAccount
import io.github.mr3zee.artlibrary.library.nowInMicros
import io.github.mr3zee.artlibrary.library.orInvalid
import io.github.mr3zee.artlibrary.library.parseId
import io.github.mr3zee.artlibrary.library.toSql
import kotlin.time.Clock
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.anyFrom
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.batchInsert
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.select

/**
 * The letters that the reader of an account opened (P-263). Each query has the ID of the account, so no call reads or changes the list of another one.
 * No message of an error has the ID of a letter.
 */
class OpenedLetters(private val database: ServiceDatabase, private val clock: Clock) {
    /** The newest one first. */
    suspend fun all(accountId: String): List<String> = database.query {
        read((findAccount(accountId) ?: accountNotFound())[AccountTable.id])
    }

    /** Adds [opened], removes [gone], and returns the new list. */
    suspend fun change(accountId: String, opened: List<String>, gone: List<String>): List<String> {
        validateLetterIds(opened + gone).orInvalid()
        return database.write {
            val account = lockAccount(parseId(accountId))[AccountTable.id]
            val now = clock.nowInMicros().toSql()
            OpenedLetterTable.batchInsert(opened.distinct(), ignore = true, shouldReturnGeneratedValues = false) { id ->
                this[OpenedLetterTable.accountId] = account
                this[OpenedLetterTable.letterId] = id
                this[OpenedLetterTable.openedAt] = now
            }
            delete(account, gone)
            val ids = read(account)
            delete(account, ids.drop(LetterLimits.MAX_OPENED))
            ids.take(LetterLimits.MAX_OPENED)
        }
    }

    private fun read(account: Uuid): List<String> = OpenedLetterTable.select(OpenedLetterTable.letterId)
        .where { OpenedLetterTable.accountId eq account }
        .orderBy(OpenedLetterTable.openedAt to SortOrder.DESC, OpenedLetterTable.letterId to SortOrder.ASC)
        .map { it[OpenedLetterTable.letterId] }

    private fun delete(account: Uuid, ids: List<String>) {
        if (ids.isEmpty()) return
        OpenedLetterTable.deleteWhere { (accountId eq account) and (letterId eq anyFrom(ids)) }
    }
}
