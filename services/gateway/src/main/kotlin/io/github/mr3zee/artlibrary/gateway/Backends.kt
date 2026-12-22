package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.grpc.health.v1.Health
import io.opentelemetry.api.OpenTelemetry
import kotlinx.rpc.withService

/** The services that the gateway calls. */
internal class Backends(
    val catalog: CatalogService,
    val library: LibraryService,
    val accounts: AccountService,
    /** The health service of each backend by the name of the backend. */
    val health: Map<String, Health>,
)

/** The gRPC connections. They connect on the first call, so the backends can start after the gateway. */
internal class BackendConnections(config: GatewayConfig, telemetry: OpenTelemetry) : AutoCloseable {
    private val catalog = grpcClient(config.catalogAddress, telemetry)
    private val library = grpcClient(config.libraryAddress, telemetry)

    val backends = Backends(
        catalog = catalog.withService(),
        library = library.withService(),
        accounts = library.withService(),
        health = mapOf("catalog" to catalog.withService(), "library" to library.withService()),
    )

    override fun close() {
        closeAll(listOf(AutoCloseable { catalog.shutdownNow() }, AutoCloseable { library.shutdownNow() }))
    }
}
