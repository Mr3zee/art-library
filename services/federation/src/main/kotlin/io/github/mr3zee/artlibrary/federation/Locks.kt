package io.github.mr3zee.artlibrary.federation

import java.security.MessageDigest
import org.jetbrains.exposed.v1.core.LongColumnType
import org.jetbrains.exposed.v1.core.statements.StatementType
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction

// The locks of the database. A transaction takes them in this order: accounts, then domains. Each group has a fixed order too. So
// two transactions never wait for each other. A transaction holds its locks until its end.

/**
 * Locks accounts by their user names. Each change of a record of an account holds the lock of the account.
 *
 * The lock isn't a row lock: a user name without an account has no row, and its lock must cost the same (P-046).
 */
internal fun JdbcTransaction.lockAccounts(userNames: Set<String>) = lock("pg_advisory_xact_lock", userNames)

/** Stops all changes of the records with [domain]. Each change of the keys of the domain holds this lock. */
internal fun JdbcTransaction.lockDomain(domain: String) = lock("pg_advisory_xact_lock", setOf(domainKey(domain)))

/** Stops a change of the keys of [domains]. Each change of a record with another instance holds this lock. */
internal fun JdbcTransaction.shareDomains(domains: Set<String>) =
    lock("pg_advisory_xact_lock_shared", domains.map(::domainKey).toSet())

/** No user name has a colon. */
private fun domainKey(domain: String) = "domain:$domain"

private fun JdbcTransaction.lock(function: String, names: Set<String>) {
    for (key in names.map(::lockKey).sorted()) {
        exec("SELECT $function(?)", args = listOf(LongColumnType() to key), explicitStatementType = StatementType.SELECT)
    }
}

private fun lockKey(name: String): Long {
    val hash = MessageDigest.getInstance("SHA-256").digest(name.encodeToByteArray())
    return hash.take(Long.SIZE_BYTES).fold(0L) { key, byte -> (key shl Byte.SIZE_BITS) or (byte.toLong() and 0xff) }
}
