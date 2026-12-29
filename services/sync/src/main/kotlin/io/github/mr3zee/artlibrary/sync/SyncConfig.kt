package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK

/** @property libraryAddress `host:port` of the library service */
data class SyncConfig(val grpc: GrpcServiceConfig, val libraryAddress: String = "$LOOPBACK:8482") {
    companion object {
        fun fromEnvironment(environment: Environment = Environment()): SyncConfig {
            val default = SyncConfig(GrpcServiceConfig.fromEnvironment("sync", defaultPort = 8485, environment))
            return default.copy(libraryAddress = environment.string("LIBRARY_ADDRESS", default.libraryAddress))
        }
    }
}
