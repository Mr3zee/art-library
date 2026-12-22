package io.github.mr3zee.artlibrary.gateway.conformance

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.common.grpcServer
import io.github.mr3zee.artlibrary.gateway.Gateway
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.gateway.TimeLimits
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.opentelemetry.api.OpenTelemetry
import kotlinx.rpc.registerService

/** The real gateway, which calls the services over gRPC. */
internal class RunningGateway(
    catalog: CatalogService,
    library: LibraryService,
    accounts: AccountService,
    limits: TimeLimits = TimeLimits(),
) : AutoCloseable {
    private val services = grpcServer(LOOPBACK, 0, OpenTelemetry.noop()) {
        services {
            registerService<CatalogService> { catalog }
            registerService<LibraryService> { library }
            registerService<AccountService> { accounts }
        }
    }.start()
    private val gateway = "$LOOPBACK:${services.port}".let { address ->
        Gateway.start(GatewayConfig(LOOPBACK, port = 0, address, address), OpenTelemetry.noop(), limits)
    }

    val port = gateway.port
    val url = "http://$LOOPBACK:$port"

    override fun close() = closeAll(listOf(AutoCloseable { services.shutdownNow() }, gateway))
}
