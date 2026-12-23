package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.GrpcService
import io.github.mr3zee.artlibrary.library.account.Accounts
import io.github.mr3zee.artlibrary.library.account.Argon2PasswordHasher
import io.github.mr3zee.artlibrary.library.account.InMemoryAttemptLimiter
import io.github.mr3zee.artlibrary.library.account.PasswordHasher
import io.github.mr3zee.artlibrary.library.collection.Libraries
import io.github.mr3zee.artlibrary.library.grpc.AccountServiceImpl
import io.github.mr3zee.artlibrary.library.grpc.LibraryServiceImpl
import io.github.mr3zee.artlibrary.library.grpc.SharingServiceImpl
import io.github.mr3zee.artlibrary.library.sharing.Sharing
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.opentelemetry.api.OpenTelemetry
import kotlin.time.Clock
import kotlinx.rpc.registerService

fun startLibrary(
    config: LibraryConfig,
    telemetry: OpenTelemetry,
    clock: Clock = Clock.System,
    passwords: PasswordHasher = Argon2PasswordHasher(),
): GrpcService = GrpcService.start("library", config.grpc, telemetry) { database ->
    val accounts = Accounts(
        database = database,
        instanceName = config.instanceName,
        registrationMode = config.registrationMode,
        passwords = passwords,
        signInLimiter = InMemoryAttemptLimiter(config.attemptLimits, clock),
        passwordChangeLimiter = InMemoryAttemptLimiter(config.attemptLimits, clock),
        registrationLimiter = InMemoryAttemptLimiter(config.registrationLimits, clock),
        clock = clock,
    )
    val libraries = Libraries(database, clock)
    val sharing = Sharing(database)
    registerService<AccountService> { AccountServiceImpl(accounts) }
    registerService<LibraryService> { LibraryServiceImpl(libraries) }
    registerService<SharingService> { SharingServiceImpl(libraries, sharing) }
}
