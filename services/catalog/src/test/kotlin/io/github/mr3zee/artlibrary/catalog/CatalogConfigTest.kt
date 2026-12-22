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
    fun reportsUnusableCoverDirectory(@TempDir directory: Path) {
        val file = directory.resolve("file").createFile()
        val grpc = GrpcServiceConfig(LOOPBACK, port = 0, database = DatabaseConfig("unused", "", ""))
        val exception = assertFailsWith<StartupException> {
            startCatalog(CatalogConfig(grpc, coverDir = file), OpenTelemetry.noop())
        }
        assertContains(exception.message.orEmpty(), file.toString())
    }
}
