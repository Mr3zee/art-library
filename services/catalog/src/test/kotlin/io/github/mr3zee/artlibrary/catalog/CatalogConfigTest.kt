package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.StartupException
import io.opentelemetry.api.OpenTelemetry
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path
import kotlin.io.path.Path
import kotlin.io.path.createFile
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class CatalogConfigTest {
    private val password = "CATALOG_DB_PASSWORD" to "p"

    @Test
    fun hasDefaults() {
        val config = CatalogConfig.fromEnvironment(Environment(mapOf(password)))
        assertEquals(Path("./data/covers"), config.coverDir)
        assertNull(config.googleBooksApiKey)
        assertEquals(500, config.maxNewRecordsPerDay)
        assertTrue(Regex("""ArtLibrary/\d+\.\d+\.\d+(-SNAPSHOT)?""").matches(config.userAgent), config.userAgent)
    }

    @Test
    fun readsVariablesAndHidesKey() {
        val variables = mapOf(
            password,
            "CATALOG_COVER_DIR" to "/covers",
            "CATALOG_USER_AGENT" to "Agent",
            "CATALOG_GOOGLE_BOOKS_API_KEY" to "hunter2",
        )
        val config = CatalogConfig.fromEnvironment(Environment(variables))
        assertEquals(Path("/covers"), config.coverDir)
        assertEquals("Agent" to "hunter2", config.userAgent to config.googleBooksApiKey)
        assertFalse("hunter2" in config.toString())
    }

    @Test
    fun checksHeaderValues() {
        fun config(name: String, value: String) =
            CatalogConfig.fromEnvironment(Environment(mapOf(password, name to value)))

        assertEquals("k", config("CATALOG_GOOGLE_BOOKS_API_KEY", " k\n").googleBooksApiKey)
        assertNull(config("CATALOG_GOOGLE_BOOKS_API_KEY", " \n").googleBooksApiKey)
        for (name in listOf("CATALOG_GOOGLE_BOOKS_API_KEY", "CATALOG_USER_AGENT")) {
            for (value in listOf("hunter\n2", "hunter\u00002", "hunter\u00e9")) {
                val exception = assertFailsWith<StartupException> { config(name, value) }
                assertContains(exception.message.orEmpty(), name)
                assertFalse("hunter" in exception.message.orEmpty())
            }
        }
    }

    @Test
    fun checksLimitOfRecords() {
        fun limit(value: String) =
            CatalogConfig.fromEnvironment(Environment(mapOf(password, "CATALOG_MAX_NEW_RECORDS_PER_DAY" to value))).maxNewRecordsPerDay

        assertEquals(20, limit(" 20 "))
        for (value in listOf("0", "-1", "100001", "many")) {
            assertContains(assertFailsWith<StartupException> { limit(value) }.message.orEmpty(), "CATALOG_MAX_NEW_RECORDS_PER_DAY")
        }
    }

    @Test
    fun reportsUnusableCoverDirectory(@TempDir directory: Path) {
        val file = directory.resolve("file").createFile()
        val grpc = GrpcServiceConfig(LOOPBACK, port = 0, database = DatabaseConfig("unused", "", ""))
        val exception = assertFailsWith<StartupException> {
            startCatalog(CatalogConfig(grpc, coverDir = file), OpenTelemetry.noop())
        }
        assertContains(exception.message.orEmpty(), file.toString())
    }
}
