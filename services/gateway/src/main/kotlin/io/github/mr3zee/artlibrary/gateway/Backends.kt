package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.friends.v1.FriendsService
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettingsService
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.sync.v1.ImportService
import io.grpc.health.v1.Health
import io.opentelemetry.api.OpenTelemetry
import kotlinx.rpc.withService

/** The services that the gateway calls. */
internal class Backends(
    val catalog: CatalogService,
    val records: RecordService,
    val library: LibraryService,
    val accounts: AccountService,
    val sharing: SharingService,
    val friends: FriendsService,
    val visits: VisitService,
    val instanceSettings: InstanceSettingsService,
    val accountAdministration: AccountAdministrationService,
    val imports: ImportService,
    /**
     * The health service by the name of the backend. `federation` and `sync` aren't in it, because the own library works without them.
     */
    val health: Map<String, Health>,
)

/** The gRPC connections. They connect on the first call, so the backends can start after the gateway. */
internal class BackendConnections(config: GatewayConfig, telemetry: OpenTelemetry) : AutoCloseable {
    private val catalog = grpcClient(config.catalogAddress, telemetry)
    private val library = grpcClient(config.libraryAddress, telemetry)
    private val federation = grpcClient(config.federationAddress, telemetry)
    private val sync = grpcClient(config.syncAddress, telemetry)

    val backends = Backends(
        catalog = catalog.withService(),
        records = catalog.withService(),
        library = library.withService(),
        accounts = library.withService(),
        sharing = library.withService(),
        friends = federation.withService(),
        visits = federation.withService(),
        instanceSettings = federation.withService(),
        accountAdministration = library.withService(),
        imports = sync.withService(),
        health = mapOf("catalog" to catalog.withService(), "library" to library.withService()),
    )

    override fun close() {
        closeAll(listOf(catalog, library, federation, sync).map { AutoCloseable { it.shutdownNow() } })
    }
}
