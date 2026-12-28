package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.GrpcService
import io.github.mr3zee.artlibrary.library.account.Accounts
import io.github.mr3zee.artlibrary.library.account.Administration
import io.github.mr3zee.artlibrary.library.account.Argon2PasswordHasher
import io.github.mr3zee.artlibrary.library.account.InMemoryAttemptLimiter
import io.github.mr3zee.artlibrary.library.account.OpenedLetters
import io.github.mr3zee.artlibrary.library.account.PasswordHasher
import io.github.mr3zee.artlibrary.library.account.storeFirstRegistrationMode
import io.github.mr3zee.artlibrary.library.collection.Libraries
import io.github.mr3zee.artlibrary.library.grpc.AccountAdministrationServiceImpl
import io.github.mr3zee.artlibrary.library.grpc.AccountServiceImpl
import io.github.mr3zee.artlibrary.library.grpc.LibraryServiceImpl
import io.github.mr3zee.artlibrary.library.grpc.SharingServiceImpl
import io.github.mr3zee.artlibrary.library.sharing.Sharing
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.opentelemetry.api.OpenTelemetry
import kotlin.time.Clock
import kotlin.time.TimeSource
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.registerService

/** @param time for the limits of attempts. A change of [clock] must not make a block longer. */
fun startLibrary(
    config: LibraryConfig,
    telemetry: OpenTelemetry,
    clock: Clock = Clock.System,
    passwords: PasswordHasher = Argon2PasswordHasher(),
    time: TimeSource = TimeSource.Monotonic,
): GrpcService = GrpcService.start("library", config.grpc, telemetry) { database ->
    runBlocking { storeFirstRegistrationMode(database, config.firstRegistrationMode) }
    val accounts = Accounts(
        database = database,
        instanceName = config.instanceName,
        instanceWings = config.instanceWings,
        passwords = passwords,
        signInLimiter = InMemoryAttemptLimiter(config.attemptLimits, time),
        passwordChangeLimiter = InMemoryAttemptLimiter(config.attemptLimits, time),
        registrationLimiter = InMemoryAttemptLimiter(config.registrationLimits, time),
        passwordLinkLimiter = InMemoryAttemptLimiter(config.passwordLinkLimits, time),
        clock = clock,
    )
    val libraries = Libraries(database, clock, config.maxCrateItems, config.maxCrossedOutLines, config.maxDeliveryLines, config.instanceWings)
    val sharing = Sharing(database, config.instanceWings)
    registerService<AccountService> { AccountServiceImpl(accounts, OpenedLetters(database, clock)) }
    registerService<AccountAdministrationService> { AccountAdministrationServiceImpl(Administration(database, accounts::forget, clock)) }
    registerService<LibraryService> { LibraryServiceImpl(libraries) }
    registerService<SharingService> { SharingServiceImpl(libraries, sharing) }
}
