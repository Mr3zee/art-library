package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.common.GrpcService
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.sync.grpc.ImportServiceImpl
import io.github.mr3zee.artlibrary.sync.storage.DatabaseImportStore
import io.github.mr3zee.artlibrary.sync.v1.ImportService
import io.opentelemetry.api.OpenTelemetry
import kotlin.time.Clock
import kotlinx.rpc.registerService
import kotlinx.rpc.withService

/** The running `sync` service. */
class SyncServer internal constructor(private val grpc: GrpcService, private val resources: List<AutoCloseable>) : AutoCloseable {
    val port: Int get() = grpc.port

    override fun close() = closeAll(resources)
}

/** The library service can start later: the first call connects to it. */
fun startSync(config: SyncConfig, telemetry: OpenTelemetry, clock: Clock = Clock.System): SyncServer {
    // Each resource uses only the ones before it.
    val resources = mutableListOf<AutoCloseable>()
    try {
        val client = grpcClient(config.libraryAddress, telemetry).also { resources += AutoCloseable { it.shutdownNow() } }
        lateinit var store: ImportStore
        val grpc = GrpcService.start("sync", config.grpc, telemetry) { database ->
            store = DatabaseImportStore(database)
            val imports = Imports(GrpcOwnLibrary(client.withService<LibraryService>()), store, clock, config.limits)
            registerService<ImportService> { ImportServiceImpl(imports) }
        }.also { resources += it }
        resources += DeletedAccounts(store, clock)
        return SyncServer(grpc, resources)
    } catch (e: Throwable) {
        closeAll(resources)
        throw e
    }
}
