package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.sync.storage.DatabaseImportStore

/** The store of the service with an empty database. */
class StoreForTest : AutoCloseable {
    val config: DatabaseConfig = TestPostgres.createDatabase("sync")
    private val database = ServiceDatabase.open("sync", config)
    val store = DatabaseImportStore(database)

    override fun close() = database.close()
}
