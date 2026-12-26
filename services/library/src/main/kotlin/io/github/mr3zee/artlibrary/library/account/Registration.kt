package io.github.mr3zee.artlibrary.library.account

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.library.InstanceSettingsTable
import org.jetbrains.exposed.v1.core.statements.StatementType
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update

// Who can register. The database has the only value, and no code keeps a copy, so a change has its effect at once.

/** Stores [mode] at the first start of the instance. At each later start, the stored value wins. */
internal suspend fun storeFirstRegistrationMode(database: ServiceDatabase, mode: RegistrationMode) {
    database.write { InstanceSettingsTable.insertIgnore { it[registrationMode] = mode } }
}

/** Needs a transaction. */
internal fun readRegistrationMode(): RegistrationMode = InstanceSettingsTable.selectAll().single()[InstanceSettingsTable.registrationMode]

/** Waits for each registration that runs. So after the commit, no account comes with the rules of the old mode. */
internal fun JdbcTransaction.storeRegistrationMode(mode: RegistrationMode) {
    lockRegistrations()
    InstanceSettingsTable.update { it[registrationMode] = mode }
}

/** One registration at a time, until the end of the transaction. `Administration` has the lock 2. */
internal fun JdbcTransaction.lockRegistrations() {
    exec("SELECT pg_advisory_xact_lock(1)", explicitStatementType = StatementType.SELECT)
}
