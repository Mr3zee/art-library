package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.catalog.FOX_COVER
import io.github.mr3zee.artlibrary.catalog.FOX_ISBN
import io.github.mr3zee.artlibrary.catalog.FakeWeb
import io.github.mr3zee.artlibrary.catalog.addFox
import io.github.mr3zee.artlibrary.catalog.cover.CoverConverter
import io.github.mr3zee.artlibrary.catalog.cover.CoverService
import io.github.mr3zee.artlibrary.catalog.cover.CoverVariants
import io.github.mr3zee.artlibrary.catalog.noLimit
import io.github.mr3zee.artlibrary.catalog.source.OpenLibrary
import io.github.mr3zee.artlibrary.catalog.source.SourceHttp
import io.github.mr3zee.artlibrary.catalog.storage.CoverFiles
import io.github.mr3zee.artlibrary.catalog.storage.CoverRepository
import io.github.mr3zee.artlibrary.catalog.storage.EditionRepository
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.testTimeSource
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.seconds

/** Lookups in virtual time with a real database. */
@OptIn(ExperimentalCoroutinesApi::class)
class EditionServiceTest {
    @TempDir
    lateinit var coverDir: Path

    @Test
    fun slowCoverDoesNotFailTheLookup() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val web = FakeWeb(dispatcher).apply {
            addFox()
            on(FOX_COVER) { awaitCancellation() }
        }
        ServiceDatabase.open("catalog", TestPostgres.createDatabase("catalog"), dispatcher).use { database ->
            val http = SourceHttp(web.engine, "TestAgent", OpenTelemetry.noop(), noLimit)
            val files = CoverFiles.open(coverDir)
            val converter = CoverConverter(backgroundScope)
            val covers =
                CoverService(CoverRepository(database, maxNewPerDay = 500), files, converter, CoverVariants(files, converter, backgroundScope))
            val sources = SourceQueries(listOf(OpenLibrary(http, testTimeSource)))
            val editions = EditionService(
                EditionRepository(database), covers, http, sources, backgroundScope, sourceTimeLimit = 8.seconds, testTimeSource,
            )
            val edition = editions.lookupByIsbn(FOX_ISBN)
            assertEquals("Fantastic Mr. Fox", edition.data.title)
            assertNull(edition.cover)
            assertEquals(1, web.requestsTo(FOX_COVER))
            assertEquals(8_000, currentTime)
        }
    }
}
