package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.sync.file.FileLimits
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class SyncConfigTest {
    private fun config(vararg values: Pair<String, String>) = SyncConfig.fromEnvironment(Environment(mapOf("SYNC_DB_PASSWORD" to "secret") + values))

    @Test
    fun readsTheConfiguration() {
        val default = config()
        assertEquals(LOOPBACK to 8485, default.grpc.host to default.grpc.port)
        assertEquals("jdbc:postgresql://localhost:15432/sync" to "sync", default.grpc.database.let { it.jdbcUrl to it.user })
        assertEquals("127.0.0.1:8482", default.libraryAddress)
        assertEquals(FileLimits(10 * 1024 * 1024, 20_000, 200), default.limits)
        // The Compose file passes an empty text for a setting that nobody set.
        assertEquals(default.limits, config("SYNC_MAX_FILE_MIB" to "", "SYNC_MAX_FILE_ROWS" to "", "SYNC_MAX_FILE_COLUMNS" to "").limits)
        val custom = config("SYNC_MAX_FILE_MIB" to "2", "SYNC_MAX_FILE_ROWS" to "300", "SYNC_MAX_FILE_COLUMNS" to "50")
        assertEquals(FileLimits(2 * 1024 * 1024, 300, 50), custom.limits)
        assertFailsWith<StartupException> { SyncConfig.fromEnvironment(Environment(emptyMap())) }
    }

    @Test
    fun refusesALimitOutsideItsRange() {
        val wrong = mapOf(
            "SYNC_MAX_FILE_MIB" to listOf("0", "33", "-1", "x"),
            "SYNC_MAX_FILE_ROWS" to listOf("0", "100001", "99999999999"),
            "SYNC_MAX_FILE_COLUMNS" to listOf("49", "1001"),
        )
        for ((name, values) in wrong) for (value in values) assertFailsWith<StartupException>("$name=$value") { config(name to value) }
    }
}
