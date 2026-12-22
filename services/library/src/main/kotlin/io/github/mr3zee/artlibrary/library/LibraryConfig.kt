package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig

data class LibraryConfig(val grpc: GrpcServiceConfig) {
    companion object {
        fun fromEnvironment(environment: Environment = Environment()) = LibraryConfig(
            grpc = GrpcServiceConfig.fromEnvironment("library", defaultPort = 8482, environment),
        )
    }
}
