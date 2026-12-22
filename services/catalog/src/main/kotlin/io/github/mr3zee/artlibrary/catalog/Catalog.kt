package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcService
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import kotlinx.rpc.registerService

fun catalogConfig(environment: Environment = Environment()) = GrpcServiceConfig(
    port = environment.port("CATALOG_GRPC_PORT", 8481),
    database = DatabaseConfig.fromEnvironment("catalog", environment),
)

fun startCatalog(config: GrpcServiceConfig = catalogConfig()): GrpcService =
    GrpcService.start("catalog", config) {
        registerService<CatalogService> { StubCatalogService() }
    }
