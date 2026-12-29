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
class SyncServer internal constructor(private val grpc: GrpcService, private val connections: AutoCloseable) : AutoCloseable {
    val port: Int get() = grpc.port

    override fun close() = closeAll(listOf(connections, grpc))
}

/** The library service can start later: the first call connects to it. */
fun startSync(config: SyncConfig, telemetry: OpenTelemetry, clock: Clock = Clock.System): SyncServer {
    val client = grpcClient(config.libraryAddress, telemetry)
    val connections = AutoCloseable { client.shutdownNow() }
    try {
        val grpc = GrpcService.start("sync", config.grpc, telemetry) { database ->
            val imports = Imports(GrpcOwnLibrary(client.withService<LibraryService>()), DatabaseImportStore(database), clock)
            registerService<ImportService> { ImportServiceImpl(imports) }
        }
        return SyncServer(grpc, connections)
    } catch (e: Throwable) {
        connections.close()
        throw e
    }
}
