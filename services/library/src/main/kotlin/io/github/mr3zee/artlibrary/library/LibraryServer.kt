package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.GrpcService
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.opentelemetry.api.OpenTelemetry
import kotlinx.rpc.registerService

fun startLibrary(config: LibraryConfig, telemetry: OpenTelemetry): GrpcService =
    GrpcService.start("library", config.grpc, telemetry) {
        registerService<AccountService> { AccountServiceImpl() }
        registerService<LibraryService> { LibraryServiceImpl() }
    }
