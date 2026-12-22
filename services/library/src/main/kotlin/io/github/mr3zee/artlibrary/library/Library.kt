package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcService
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig

fun libraryConfig(environment: Environment = Environment()) = GrpcServiceConfig(
    port = environment.port("LIBRARY_GRPC_PORT", 8482),
    database = DatabaseConfig.fromEnvironment("library", environment),
)

fun startLibrary(config: GrpcServiceConfig = libraryConfig()): GrpcService = GrpcService.start("library", config)
