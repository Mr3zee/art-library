package io.github.mr3zee.artlibrary.gateway.conformance

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TrustedProxies
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.common.grpcServer
import io.github.mr3zee.artlibrary.friends.v1.FriendsService
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.gateway.Gateway
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.gateway.TimeLimits
import io.github.mr3zee.artlibrary.gateway.export.ExportLimits
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.sync.v1.ImportService
import io.opentelemetry.api.OpenTelemetry
import kotlinx.rpc.registerService

/** The real gateway, which calls the services over gRPC. */
internal class RunningGateway(
    catalog: CatalogService,
    library: LibraryService,
    accounts: AccountService,
    limits: TimeLimits = TimeLimits(),
    visits: VisitService = unused(),
    friends: FriendsService = unused(),
    telemetry: OpenTelemetry = OpenTelemetry.noop(),
    trustedProxies: TrustedProxies = TrustedProxies.NONE,
    administration: AccountAdministrationService = unused(),
    records: RecordService = unused(),
    sharing: SharingService = unused(),
    exports: ExportLimits = ExportLimits(),
    imports: ImportService = unused(),
) : AutoCloseable {
    private val services = grpcServer(LOOPBACK, 0, OpenTelemetry.noop()) {
        services {
            registerService<CatalogService> { catalog }
            registerService<RecordService> { records }
            registerService<LibraryService> { library }
            registerService<AccountService> { accounts }
            registerService<AccountAdministrationService> { administration }
            registerService<SharingService> { sharing }
            registerService<VisitService> { visits }
            registerService<FriendsService> { friends }
            registerService<ImportService> { imports }
        }
    }.start()
    private val gateway = "$LOOPBACK:${services.port}".let { address ->
        val config = GatewayConfig(
            LOOPBACK, port = 0, address, address, federationAddress = address, trustedProxies = trustedProxies, syncAddress = address,
        )
        Gateway.start(config, telemetry, limits, exports)
    }

    val port = gateway.port
    val url = "http://$LOOPBACK:$port"

    override fun close() = closeAll(listOf(AutoCloseable { services.shutdownNow() }, gateway))
}
