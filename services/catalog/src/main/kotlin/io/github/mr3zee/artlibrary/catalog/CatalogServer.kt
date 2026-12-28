package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.catalog.core.AccountData
import io.github.mr3zee.artlibrary.catalog.core.CoverQueue
import io.github.mr3zee.artlibrary.catalog.core.EditionService
import io.github.mr3zee.artlibrary.catalog.core.IsbnBatchService
import io.github.mr3zee.artlibrary.catalog.core.RecordService
import io.github.mr3zee.artlibrary.catalog.core.SourceQueries
import io.github.mr3zee.artlibrary.catalog.core.UnusedCovers
import io.github.mr3zee.artlibrary.catalog.cover.CoverConverter
import io.github.mr3zee.artlibrary.catalog.cover.CoverService
import io.github.mr3zee.artlibrary.catalog.cover.CoverVariants
import io.github.mr3zee.artlibrary.catalog.grpc.CatalogGrpcService
import io.github.mr3zee.artlibrary.catalog.grpc.RecordGrpcService
import io.github.mr3zee.artlibrary.catalog.source.GoogleBooks
import io.github.mr3zee.artlibrary.catalog.source.OpenLibrary
import io.github.mr3zee.artlibrary.catalog.source.RateLimit
import io.github.mr3zee.artlibrary.catalog.source.SourceHttp
import io.github.mr3zee.artlibrary.catalog.source.SourceRegistry
import io.github.mr3zee.artlibrary.catalog.source.openLibraryLimit
import io.github.mr3zee.artlibrary.catalog.storage.AccountDataRepository
import io.github.mr3zee.artlibrary.catalog.storage.CoverDownloadRepository
import io.github.mr3zee.artlibrary.catalog.storage.CoverFiles
import io.github.mr3zee.artlibrary.catalog.storage.CoverRepository
import io.github.mr3zee.artlibrary.catalog.storage.EditionRepository
import io.github.mr3zee.artlibrary.catalog.storage.IsbnBatchRepository
import io.github.mr3zee.artlibrary.catalog.storage.RecordRepository
import io.github.mr3zee.artlibrary.catalog.storage.UnusedCoverRepository
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.common.GrpcService
import io.github.mr3zee.artlibrary.common.closeAll
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.engine.java.Java
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.rpc.registerService
import org.slf4j.LoggerFactory
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import io.github.mr3zee.artlibrary.catalog.v1.RecordService as ProtoRecordService

/** The running catalog service. */
class CatalogServer internal constructor(
    private val grpc: GrpcService,
    private val resources: List<AutoCloseable>,
    private val background: Job,
) : AutoCloseable {
    val port: Int get() = grpc.port

    // The work in the background stops first, because it uses the database and the HTTP client.
    override fun close() = closeAll(resources + grpc + AutoCloseable { stopBackground() })

    private fun stopBackground() = runBlocking {
        background.cancel()
        withTimeoutOrNull(5.seconds) { background.join() }
    }
}

fun startCatalog(config: CatalogConfig, telemetry: OpenTelemetry): CatalogServer =
    startCatalog(config, telemetry, Java.create())

/** The time for all requests to the sources in one call. The gateway waits 10 seconds for the call. */
private val SOURCE_TIME_LIMIT = 8.seconds

/** @param engine sends the requests to the sources. The server closes it. */
internal fun startCatalog(
    config: CatalogConfig,
    telemetry: OpenTelemetry,
    engine: HttpClientEngine,
    sourceTimeLimit: Duration = SOURCE_TIME_LIMIT,
    openLibraryLimit: RateLimit = openLibraryLimit(config.userAgent),
): CatalogServer {
    // Without this property, the image code starts a graphical application on macOS.
    System.setProperty("java.awt.headless", "true")

    val http = SourceHttp(engine, config.userAgent, telemetry, openLibraryLimit)
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val resources = listOf(engine, http, AutoCloseable { scope.cancel() })
    try {
        val files = CoverFiles.open(config.coverDir)
        // No film, series, or game has a source yet.
        val sources = SourceRegistry(books = listOfNotNull(OpenLibrary(http), config.googleBooksApiKey?.let { GoogleBooks(http, it) }))
        if (config.googleBooksApiKey == null) {
            LoggerFactory.getLogger(CatalogServer::class.java)
                .info("CATALOG_GOOGLE_BOOKS_API_KEY isn't set, so the only source is Open Library")
        }
        lateinit var background: Job
        val grpc = GrpcService.start("catalog", config.grpc, telemetry) { database ->
            val converter = CoverConverter(scope)
            val variants = CoverVariants(files, converter, scope)
            val covers = CoverService(CoverRepository(database, config.maxNewCoversPerDay), files, converter, variants)
            val repository = EditionRepository(database, config.maxNewRecordsPerDay)
            val editions = EditionService(repository, covers, http, SourceQueries(sources.books), scope, sourceTimeLimit)
            val coverQueue = CoverQueue(CoverDownloadRepository(database), editions::downloadCover)
            val batches = IsbnBatchService(repository, IsbnBatchRepository(database), coverQueue, sources.books)
            val records = RecordService(RecordRepository(database, config.maxNewRecordsPerDay), covers)
            val accountData = AccountData(AccountDataRepository(database, files))
            val unusedCovers = UnusedCovers(UnusedCoverRepository(database, files))
            background = scope.launch {
                launch { accountData.cleanUp() }
                launch { unusedCovers.cleanUp() }
                launch { coverQueue.run() }
                launch { batches.run() }
            }
            registerService<CatalogService> { CatalogGrpcService(editions, covers, batches, accountData) }
            registerService<ProtoRecordService> { RecordGrpcService(records, sources) }
        }
        return CatalogServer(grpc, resources, background)
    } catch (e: Throwable) {
        closeAll(resources)
        throw e
    }
}
