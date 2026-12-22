package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.common.GrpcService
import io.opentelemetry.api.OpenTelemetry
import kotlinx.rpc.registerService

fun startCatalog(config: CatalogConfig, telemetry: OpenTelemetry): GrpcService =
    GrpcService.start("catalog", config.grpc, telemetry) {
        registerService<CatalogService> { StubCatalogService() }
    }
