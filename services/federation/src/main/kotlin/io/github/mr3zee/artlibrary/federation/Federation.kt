package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.common.GrpcService
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.federation.friends.Friends
import io.github.mr3zee.artlibrary.federation.grpc.FriendsServiceImpl
import io.github.mr3zee.artlibrary.federation.grpc.InstanceSettingsServiceImpl
import io.github.mr3zee.artlibrary.federation.grpc.LibraryAccounts
import io.github.mr3zee.artlibrary.federation.grpc.VisitLimits
import io.github.mr3zee.artlibrary.federation.grpc.VisitServiceImpl
import io.github.mr3zee.artlibrary.federation.instance.Instance
import io.github.mr3zee.artlibrary.friends.v1.FriendsService
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettingsService
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.opentelemetry.api.OpenTelemetry
import kotlin.time.Clock
import kotlin.time.Duration.Companion.hours
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.registerService
import kotlinx.rpc.withService
import org.slf4j.LoggerFactory

private val CLEANUP_INTERVAL = 1.hours

/** The running federation service. */
class Federation internal constructor(
    private val grpc: GrpcService,
    private val backends: List<AutoCloseable>,
    private val cleanup: Job,
    internal val friends: Friends,
) : AutoCloseable {
    val port: Int get() = grpc.port

    // The cleanup uses the database of the server, and the calls of the server use the backends.
    override fun close() = closeAll(backends + grpc + AutoCloseable { runBlocking { cleanup.cancelAndJoin() } })
}

fun startFederation(config: FederationConfig, telemetry: OpenTelemetry, clock: Clock = Clock.System): Federation {
    // They connect on the first call, so `library` and `catalog` can start after this service.
    val library = grpcClient(config.libraryAddress, telemetry)
    val catalog = grpcClient(config.catalogAddress, telemetry)
    val backends = listOf(AutoCloseable { library.shutdownNow() }, AutoCloseable { catalog.shutdownNow() })
    try {
        lateinit var friends: Friends
        val grpc = GrpcService.start("federation", config.grpc, telemetry) { database ->
            val instance = runBlocking { Instance.open(database, config.domain, config.firstMode) }
            val accounts = LibraryAccounts(library.withService<AccountService>())
            friends = Friends(database, accounts, instance, clock)
            // One object for all calls, because it limits the reads of all visits together.
            val visits = VisitServiceImpl(
                friends, library.withService<SharingService>(), catalog.withService<CatalogService>(),
                VisitLimits(config.visitMemoryMib, config.visitMaxWait),
            )
            registerService<FriendsService> { FriendsServiceImpl(friends, instance.domain) }
            registerService<VisitService> { visits }
            registerService<InstanceSettingsService> { InstanceSettingsServiceImpl(instance, accounts) }
        }
        val cleanup = CoroutineScope(Dispatchers.Default).launch { cleanUpForever(friends) }
        return Federation(grpc, backends, cleanup, friends)
    } catch (e: Throwable) {
        closeAll(backends)
        throw e
    }
}

private suspend fun cleanUpForever(friends: Friends) {
    while (true) {
        try {
            friends.cleanUp()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            LoggerFactory.getLogger(Federation::class.java).warn("The cleanup failed. The next one starts in {}.", CLEANUP_INTERVAL, e)
        }
        delay(CLEANUP_INTERVAL)
    }
}
