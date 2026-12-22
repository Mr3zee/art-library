package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig

data class CatalogConfig(val grpc: GrpcServiceConfig) {
    companion object {
        fun fromEnvironment(environment: Environment = Environment()) = CatalogConfig(
            grpc = GrpcServiceConfig.fromEnvironment("catalog", defaultPort = 8481, environment),
        )
    }
}
