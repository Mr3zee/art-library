package io.github.mr3zee.artlibrary.sync.storage

import io.github.mr3zee.artlibrary.sync.NoAccountException
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.TextColumnType
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.statements.StatementType
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.selectAll

private const val ACCOUNT_LOCK = 1

/** Waits for each transaction that stores data of the account, and lets the next ones wait for this one. */
internal fun JdbcTransaction.lockAccount(id: Uuid) = lockAccount(id, "pg_advisory_xact_lock")

/** Fails when the account is deleted, and lets a deletion wait for this transaction. Call it first in each transaction that stores data of an account. */
internal fun JdbcTransaction.requireAccount(id: Uuid) {
    lockAccount(id, "pg_advisory_xact_lock_shared")
    if (DeletedAccountTable.selectAll().where { DeletedAccountTable.accountId eq id }.any()) throw NoAccountException()
}

private fun JdbcTransaction.lockAccount(id: Uuid, function: String) {
    exec("SELECT $function($ACCOUNT_LOCK, hashtext(?))", listOf(TextColumnType() to id.toString()), StatementType.SELECT)
}
