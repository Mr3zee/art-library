package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.common.DatabaseLock
import io.github.mr3zee.artlibrary.common.GrpcService
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.common.federation.CallMetric
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.DocumentLoadScheduler
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.common.federation.FederationException
import io.github.mr3zee.artlibrary.common.federation.FederationServerConfiguration
import io.github.mr3zee.artlibrary.common.federation.OwnCalls
import io.github.mr3zee.artlibrary.common.federation.RequestSigner
import io.github.mr3zee.artlibrary.common.federation.answerMemory
import io.github.mr3zee.artlibrary.common.federation.federationServer
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.federation.friends.AccountDirectory
import io.github.mr3zee.artlibrary.federation.friends.Friends
import io.github.mr3zee.artlibrary.federation.friends.OtherInstances
import io.github.mr3zee.artlibrary.federation.grpc.AccountDeletions
import io.github.mr3zee.artlibrary.federation.grpc.FirstAccount
import io.github.mr3zee.artlibrary.federation.grpc.FriendsServiceImpl
import io.github.mr3zee.artlibrary.federation.grpc.InstanceSettingsServiceImpl
import io.github.mr3zee.artlibrary.federation.grpc.InstanceWings
import io.github.mr3zee.artlibrary.federation.grpc.LibraryAccounts
import io.github.mr3zee.artlibrary.federation.grpc.MAX_COVERS_PER_ACCOUNT
import io.github.mr3zee.artlibrary.federation.grpc.MAX_VISITS_PER_ACCOUNT
import io.github.mr3zee.artlibrary.federation.grpc.CatalogRecords
import io.github.mr3zee.artlibrary.federation.grpc.OwnLibraries
import io.github.mr3zee.artlibrary.federation.grpc.PageTokens
import io.github.mr3zee.artlibrary.federation.grpc.Places
import io.github.mr3zee.artlibrary.federation.grpc.VisitMemory
import io.github.mr3zee.artlibrary.federation.grpc.VisitServiceImpl
import io.github.mr3zee.artlibrary.federation.instance.Instance
import io.github.mr3zee.artlibrary.federation.instance.KeyFile
import io.github.mr3zee.artlibrary.federation.instance.OwnKeys
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.github.mr3zee.artlibrary.federation.instance.SelfTest
import io.github.mr3zee.artlibrary.federation.peers.KnownPeers
import io.github.mr3zee.artlibrary.federation.peers.PeerError
import io.github.mr3zee.artlibrary.federation.remote.Delivery
import io.github.mr3zee.artlibrary.federation.remote.FriendshipAuthorization
import io.github.mr3zee.artlibrary.federation.remote.FriendshipServiceImpl
import io.github.mr3zee.artlibrary.federation.remote.INBOX_PLACES_OF_OWNER
import io.github.mr3zee.artlibrary.federation.remote.InstanceConnections
import io.github.mr3zee.artlibrary.federation.remote.InstanceNetwork
import io.github.mr3zee.artlibrary.federation.remote.InstanceServiceImpl
import io.github.mr3zee.artlibrary.federation.remote.MeasuredInstanceCalls
import io.github.mr3zee.artlibrary.federation.remote.PublicNetwork
import io.github.mr3zee.artlibrary.federation.remote.ReceivedMessages
import io.github.mr3zee.artlibrary.federation.remote.RemoteVisits
import io.github.mr3zee.artlibrary.federation.remote.SharedLibraryServiceImpl
import io.github.mr3zee.artlibrary.federation.v1.FriendshipService
import io.github.mr3zee.artlibrary.federation.v1.InstanceService
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryService
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.FriendsService
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettingsService
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.sync.v1.ImportService
import io.opentelemetry.api.OpenTelemetry
import java.io.IOException
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread
import kotlin.random.Random
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import kotlinx.rpc.grpc.server.GrpcServer
import kotlinx.rpc.registerService
import kotlinx.rpc.withService
import org.slf4j.LoggerFactory

private const val HTTPS_PORT = 443

/** The running federation service. */
class Federation internal constructor(
    private val grpc: GrpcService,
    private val resources: List<AutoCloseable>,
    internal val friends: Friends,
    internal val contact: InstanceContact?,
    internal val metrics: StoredMetrics,
    internal val deletions: AccountDeletions,
) : AutoCloseable {
    val port: Int get() = grpc.port

    /** The port for other instances, or `null` for an instance without a domain. */
    val externalPort: Int? get() = contact?.port

    private var isClosed = false

    /** The service can close itself after the loss of the database, so a second call waits for the first one and does nothing. */
    override fun close(): Unit = synchronized(this) {
        if (isClosed) return
        isClosed = true
        closeAll(resources)
    }
}

/**
 * @param onLostDatabase runs one time, when another process has the lock of the database. The service must stop then: its keys and its rules are
 *   in memory, and it doesn't see the changes of the other process. By default, it closes both ports and its jobs.
 */
fun startFederation(
    config: FederationConfig,
    telemetry: OpenTelemetry,
    clock: Clock = Clock.System,
    onLostDatabase: (Federation) -> Unit = Federation::close,
): Federation {
    val hosts = setOfNotNull(config.domain?.let(::domainOf), config.publicEndpoint?.host)
    return startFederation(config, telemetry, clock, PublicNetwork(config, hosts, telemetry), onLostDatabase = onLostDatabase)
}

/**
 * What only a test changes.
 *
 * @property hasJobs a test can run the jobs itself
 * @property hasLoadLimit the limit for the loads of own users uses the real time, also with another clock
 * @property random the random part of the delays
 * @property equalTime a shorter time makes the tests faster that don't check P-046
 * @property inboxPlacesOfOwner the waiting messages of one registrable domain. The default is [INBOX_PLACES_OF_OWNER], 1,000 of the 10,000 places.
 */
internal class FederationOptions(
    val hasJobs: Boolean = true,
    val hasLoadLimit: Boolean = true,
    val random: Random = Random.Default,
    val equalTime: Duration = EQUAL_TIME,
    val inboxPlacesOfOwner: Int = INBOX_PLACES_OF_OWNER,
)

internal fun startFederation(
    config: FederationConfig,
    telemetry: OpenTelemetry,
    clock: Clock,
    network: InstanceNetwork,
    options: FederationOptions = FederationOptions(),
    onLostDatabase: (Federation) -> Unit = Federation::close,
): Federation {
    // Each resource uses only the ones before it.
    val resources = mutableListOf<AutoCloseable>()
    try {
        // First of all, because the migration and the keys in memory need it too.
        val lock = runBlocking { DatabaseLock.open("federation", config.grpc.database) }.also { resources += it }
        // They connect on the first call, so the other services can start after this service.
        val library = grpcClient(config.libraryAddress, telemetry).also { resources += AutoCloseable { it.shutdownNow() } }
        val catalog = grpcClient(config.catalogAddress, telemetry).also { resources += AutoCloseable { it.shutdownNow() } }
        val sync = grpcClient(config.syncAddress, telemetry).also { resources += AutoCloseable { it.shutdownNow() } }
        val firstAccount = FirstAccount(library.withService<AccountService>()).also { resources += it }
        val wings = InstanceWings(library.withService<AccountService>()).also { resources += it }
        val administration = library.withService<AccountAdministrationService>()
        lateinit var friends: Friends
        lateinit var metrics: StoredMetrics
        var contact: InstanceContact? = null
        val grpc = GrpcService.start("federation", config.grpc, telemetry) { database ->
            val instance = runBlocking { Instance.open(database, config.domain, config.firstMode) }
            val accounts = LibraryAccounts(library.withService<AccountService>(), administration, firstAccount::found)
            val peers = KnownPeers(database, instance, clock)
            // One object for all calls, because it limits the reads of all visits together.
            val libraries = OwnLibraries(
                library.withService<SharingService>(), CatalogRecords(catalog.withService<CatalogService>(), catalog.withService<RecordService>()), wings,
            )
            contact = config.domain?.let { 
                InstanceContact.open(config, domainOf(it), database, accounts, instance, peers, libraries, clock, network, options, telemetry)
            }
            friends = Friends(
                database, accounts, instance,
                OtherInstances(peers, contact?.keys, onNewMessage = { contact?.onNewMessage?.send() }),
                clock, EqualTime(options.equalTime),
            )
            val visits = VisitServiceImpl(
                friends, libraries, contact?.visits,
                Places(MAX_VISITS_PER_ACCOUNT, config.visitMaxWait, ::tooManyVisits),
                VisitMemory(config.visitMemoryMib, maxWait = config.visitMaxWait, onBusy = ::tooManyVisits),
                PageTokens(),
                coverPlaces = Places(MAX_COVERS_PER_ACCOUNT, config.visitMaxWait, ::tooManyVisits),
            )
            registerService<FriendsService> { FriendsServiceImpl(friends, instance.domain) }
            registerService<VisitService> { visits }
            registerService<InstanceSettingsService> {
                InstanceSettingsServiceImpl(instance, accounts, contact, peers::knownInstances)
            }
            metrics = StoredMetrics(telemetry, database, instance, clock)
        }.also { resources += it }
        resources += metrics
        wings.start()
        contact?.let {
            firstAccount.start()
            resources += it.start(config, telemetry, isOpen = firstAccount::exists)
        }
        val deletions = AccountDeletions(administration, catalog.withService<CatalogService>(), sync.withService<ImportService>(), friends)
        val federation = Federation(grpc, resources, friends, contact, metrics, deletions)
        if (options.hasJobs) {
            val jobs = Background().also { resources += it }
            jobs.repeat("Cleanup", 1.hours) { friends.cleanUp() }
            jobs.repeat("Deleted accounts", 5.seconds) { deletions.run() }
            val isLost = AtomicBoolean()
            jobs.repeat("Lock of the database", 10.seconds) {
                // Without an answer of the database, `renew` throws, and the service waits for the database.
                if (!lock.renew() && isLost.compareAndSet(false, true)) {
                    LoggerFactory.getLogger(Federation::class.java).error(
                        "Another process of `federation` uses the database of this one. It started while Postgres or the connection was down. This process " +
                            "of `federation` stops now, because it doesn't see the changes of the other one. Run only one of them.",
                    )
                    // The end of the service waits for this job, so it needs another thread.
                    thread(name = "federation-stop") { onLostDatabase(federation) }
                }
            }
            contact?.let {
                it.repeatJobs(jobs)
                // A total for the metrics doesn't need to be newer, and it reads all friendships.
                jobs.repeat("Metrics", 5.minutes) { metrics.refresh() }
            }
        }
        return federation
    } catch (e: Throwable) {
        closeAll(resources)
        throw e
    }
}

private fun tooManyVisits(): Nothing = throw GrpcStatusCode.UNAVAILABLE.asException("Too many visits run at the moment.")

internal fun domainOf(text: String): FederationDomain =
    FederationDomain.parse(text) ?: throw StartupException("FEDERATION_DOMAIN isn't valid: \"$text\".")

/** The part of the service that has contact with other instances. It exists only with a domain. */
internal class InstanceContact private constructor(
    private val domain: FederationDomain,
    val keys: OwnKeys,
    val peers: KnownPeers,
    endpoint: PublicEndpoint,
    private val network: InstanceNetwork,
    accounts: AccountDirectory,
    private val instance: Instance,
    database: ServiceDatabase,
    libraries: OwnLibraries,
    config: FederationConfig,
    clock: Clock,
    options: FederationOptions,
    telemetry: OpenTelemetry,
) {
    val onNewMessage = Background.Signal()
    private val onReceived = Background.Signal()
    private val loads = DocumentLoadScheduler(peers, network::createLoader, telemetry) { domain, load -> peers.update(domain, load) }
    val messages = ReceivedMessages(
        database, accounts, instance, peers, clock, EqualTime(options.equalTime), options.inboxPlacesOfOwner, onReceived::send, onNewMessage::send,
    )
    val capabilities = InstanceServiceImpl(database, libraries.wings, clock)
    val sharedLibraries = SharedLibraryServiceImpl(
        messages, libraries,
        VisitMemory(sentMemoryMib, shareMib = (sentMemoryMib / 2).coerceAtLeast(1), config.visitMaxWait) { throw FederationException(FederationError.RATE_LIMITED) },
        PageTokens(),
    )
    private val connections = InstanceConnections()
    private val signer = RequestSigner(domain) { keys.current }
    private val calls = MeasuredInstanceCalls(network.createCalls(signer, connections), CallMetric(telemetry))
    private val ownCalls = OwnCalls()
    val selfTest = SelfTest(
        keys, network.createProbes(domain, endpoint, signer, ownCalls), clock,
        mode = { instance.state().mode },
        skewDays = { peers.knownInstances().mapNotNull { it.lastError }.filter { it.first == PeerError.CLOCK_SKEW }.map { it.second } },
        isWebAppPublic = config.isWebAppPublic,
    )

    /** A command for a computer in another network. The domain has only letters, digits, dots, and hyphens. */
    val outsideCommand get() = "curl --fail $documentAddress"
    val delivery = Delivery(
        database, accounts, instance, peers, calls, clock,
        options.random, load = if (options.hasLoadLimit) loads::loadForUser else network.createLoader()::load,
    )
    val visits = RemoteVisits(database, accounts, instance, libraries.wings, calls, clock, delivery::loadAfterVisit)
    private var server: GrpcServer? = null
    val port: Int? get() = server?.port

    /** The next visit connects again. */
    fun closeConnections() = connections.closeAll()

    /**
     * Opens the port for other instances. It has only the services of `artlibrary.federation.v1`.
     *
     * @param isOpen while it is false, each call gets UNAVAILABLE
     */
    fun start(config: FederationConfig, telemetry: OpenTelemetry, isOpen: () -> Boolean): AutoCloseable {
        val server = federationServer(
            config.externalHost, config.externalPort, telemetry,
            FederationServerConfiguration(
                domain, key = { keys.current }, peers, loads, FriendshipAuthorization(messages), config.trustedProxies,
                config.hasSourceLimits, ownCalls, isOpen,
            ),
        ) {
            registerService<InstanceService> { capabilities }
            registerService<FriendshipService> { FriendshipServiceImpl(messages) }
            registerService<SharedLibraryService> { sharedLibraries }
        }
        try {
            server.start()
        } catch (e: IOException) {
            loads.close()
            throw StartupException("Can't listen on ${config.externalHost}:${config.externalPort}: ${e.cause?.message ?: e.message}", e)
        }
        this.server = server
        log.info("The instance {} listens for other instances on {}:{}", domain, config.externalHost, server.port)
        return AutoCloseable { closeAll(listOf(loads, connections, AutoCloseable { stop(server) })) }
    }

    private fun stop(server: GrpcServer) = runBlocking {
        server.shutdown()
        server.awaitTermination(5.seconds)
        server.shutdownNow()
    }

    fun repeatJobs(jobs: Background) {
        jobs.repeat("Received messages", 10.seconds, onReceived) { messages.handleInbox() }
        // A slow instance keeps its own run busy, and the next runs skip it.
        jobs.repeat("Messages to other instances", 5.seconds, onNewMessage, canOverlap = true) { delivery.run() }
        jobs.repeat("Own addresses", 1.minutes) { network.refreshOwnAddresses() }
        jobs.repeat("Unused connections", 1.minutes) { connections.closeUnused() }
        jobs.repeat("Key rotation", 1.minutes) { checkRotation() }
        jobs.repeat("Rules after a failed change", 1.minutes) { instance.repair() }
    }

    /**
     * Makes a new key only when the other instances can get the document now. Otherwise nobody can check the new key, and each friendship with
     * another instance stops.
     *
     * @param keyId the current key that the administrator saw
     */
    suspend fun startRotation(keyId: String) {
        keys.requireCurrent(keyId)
        if (keys.isRotationWaiting()) return checkRotation()
        val published = keys.loadPublished(network::loadOwnDocument)
        val document = when (val load = published.load) {
            is DocumentLoad.Loaded -> load.document
            is DocumentLoad.Failed -> fail(
                ErrorKind.WRONG_STATE,
                "The rotation didn't start, because this instance can't load its own document from $documentAddress (${load.problem}). Without " +
                    "it, no friend can check the new key. Make sure that this server reaches its own public address.",
                RefusalReason.DOCUMENT_NOT_LOADED,
            )
        }
        // Another rotation can end during the load. Then this call fails here, and not because of the document.
        if (document.currentKey != keys.requireCurrent(keyId)) {
            fail(
                ErrorKind.WRONG_STATE,
                "The rotation didn't start, because $documentAddress has another key. Publish the current document first.",
                RefusalReason.DOCUMENT_HAS_OTHER_KEY,
            )
        }
        withContext(NonCancellable) {
            keys.startRotation(keyId)
            if (keys.finishRotation(published)) tellFriends()
        }
    }

    /** Signs with the next key when the other instances can see it, and tells it to the friends. */
    suspend fun checkRotation() {
        if (!keys.isRotationWaiting()) return
        val published = keys.loadPublished(network::loadOwnDocument)
        withContext(NonCancellable) { if (keys.finishRotation(published)) tellFriends() }
    }

    /** For a network that can't load its own document any more. */
    suspend fun confirmRotation(keyId: String) = withContext(NonCancellable) {
        if (keys.confirmRotation(keyId)) tellFriends()
    }

    private suspend fun tellFriends() {
        peers.greetAll()
        onNewMessage.send()
    }

    private val documentAddress get() = "https://$domain/.well-known/art-library"

    companion object {
        /** The memory for the pages of libraries that this instance sends. The instances of one registrable domain have half of it. */
        private val sentMemoryMib = (answerMemory() / (1024 * 1024)).toInt().coerceAtLeast(1)
        private val log = LoggerFactory.getLogger(InstanceContact::class.java)

        /** Fills the copy of the keys in memory, so the port can open after it. */
        fun open(
            config: FederationConfig,
            domain: FederationDomain,
            database: ServiceDatabase,
            accounts: AccountDirectory,
            instance: Instance,
            peers: KnownPeers,
            libraries: OwnLibraries,
            clock: Clock,
            network: InstanceNetwork,
            options: FederationOptions,
            telemetry: OpenTelemetry,
        ): InstanceContact = runBlocking {
            val endpoint = config.publicEndpoint ?: PublicEndpoint(domain, HTTPS_PORT)
            val keys = OwnKeys.open(database, domain, endpoint, KeyFile(config.keyFile), clock.now())
            peers.open()
            network.refreshOwnAddresses()
            InstanceContact(domain, keys, peers, endpoint, network, accounts, instance, database, libraries, config, clock, options, telemetry)
        }
    }
}
