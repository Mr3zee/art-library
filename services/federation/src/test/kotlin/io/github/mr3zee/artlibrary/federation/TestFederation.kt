package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.common.grpcServer
import io.github.mr3zee.artlibrary.federation.instance.FederationMode
import io.github.mr3zee.artlibrary.federation.remote.InstanceNetwork
import io.github.mr3zee.artlibrary.friends.v1.AcceptLetterRequest
import io.github.mr3zee.artlibrary.friends.v1.AddBlockRequest
import io.github.mr3zee.artlibrary.friends.v1.Address
import io.github.mr3zee.artlibrary.friends.v1.BlockTarget
import io.github.mr3zee.artlibrary.friends.v1.CancelRequestRequest
import io.github.mr3zee.artlibrary.friends.v1.ConfirmNewLockRequest
import io.github.mr3zee.artlibrary.friends.v1.CreateInviteRequest
import io.github.mr3zee.artlibrary.friends.v1.CreateInviteResponse
import io.github.mr3zee.artlibrary.friends.v1.DeclineLetterRequest
import io.github.mr3zee.artlibrary.friends.v1.Friends
import io.github.mr3zee.artlibrary.friends.v1.FriendsService
import io.github.mr3zee.artlibrary.friends.v1.GetFriendsRequest
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettingsService
import io.github.mr3zee.artlibrary.friends.v1.InviteTicket
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverResponse
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryResponse
import io.github.mr3zee.artlibrary.friends.v1.RemoveBlockRequest
import io.github.mr3zee.artlibrary.friends.v1.RemoveFriendRequest
import io.github.mr3zee.artlibrary.friends.v1.SendRequestRequest
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationResponse
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.description
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import kotlinx.rpc.registerService
import kotlinx.rpc.withService
import java.nio.file.Path
import java.sql.DriverManager
import java.sql.ResultSet
import kotlin.io.path.createTempDirectory
import kotlin.random.Random
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Instant

/**
 * The federation service with an empty database, fake services behind it, and a gRPC client for it.
 *
 * @param network the other instances. By default, none answers.
 * @param clock `null` for the real time
 * @param realNetwork replaces [network]
 * @param hasJobs without the jobs, the test calls [TestNetwork.settle]
 */
class TestFederation internal constructor(
    domain: String? = null,
    mode: FederationMode = FederationMode.OPEN,
    clock: TestClock? = TestClock(),
    val telemetry: OpenTelemetry = OpenTelemetry.noop(),
    val database: DatabaseConfig = TestPostgres.createDatabase(),
    internal val network: TestNetwork = TestNetwork(),
    val keyFile: Path = createTempDirectory("federation-test").resolve("instance.key"),
    hasJobs: Boolean = domain == null,
    val library: FakeLibrary = FakeLibrary(),
    realNetwork: InstanceNetwork? = null,
    configure: (FederationConfig) -> FederationConfig = { it },
) : AutoCloseable {
    private val testClock = clock
    val clock: TestClock get() = checkNotNull(testClock)
    val catalog = FakeCatalog()
    private val backends = grpcServer(LOOPBACK, 0, OpenTelemetry.noop()) {
        services {
            registerService<AccountService> { library.accountService }
            registerService<SharingService> { library.sharingService }
            registerService<CatalogService> { catalog }
        }
    }.start()
    private val backendAddress = "$LOOPBACK:${backends.port}"
    val server = startFederation(
        configure(
            FederationConfig(
                GrpcServiceConfig(LOOPBACK, port = 0, database), backendAddress, backendAddress, domain, mode,
                keyFile = keyFile, externalPort = 0,
            ),
        ),
        telemetry,
        clock ?: Clock.System,
        realNetwork ?: network.of(domain.orEmpty()),
        FederationOptions(hasJobs, hasLoadLimit = false, Random(1)),
    ).also { if (domain != null) network.instances[domain] = this }

    /** The part with contact to other instances. */
    internal val contact get() = checkNotNull(server.contact)
    internal val key get() = contact.keys.current.publicKey

    val client = grpcClient("$LOOPBACK:${server.port}", OpenTelemetry.noop())
    val friends = client.withService<FriendsService>()
    val visits = client.withService<VisitService>()
    val settings = client.withService<InstanceSettingsService>()

    suspend fun startRotation(): StartKeyRotationResponse =
        contact.keys.current.publicKey.id.let { id -> settings.startKeyRotation(StartKeyRotationRequest { keyId = id }) }

    fun person(name: String) = Person(this, library.add(name))

    fun execute(sql: String) = connect { it.createStatement().use { statement -> statement.execute(sql) } }

    fun <T> select(sql: String, read: (ResultSet) -> T): List<T> = connect { connection ->
        connection.createStatement().use { statement ->
            statement.executeQuery(sql).use { rows -> buildList { while (rows.next()) add(read(rows)) } }
        }
    }

    private fun <T> connect(block: (java.sql.Connection) -> T): T =
        DriverManager.getConnection(database.jdbcUrl, database.user, database.password).use(block)

    override fun close() {
        client.shutdownNow()
        server.close()
        backends.shutdownNow()
    }
}

/** An account, with short forms of its calls. An address is `name` or `name@domain`. */
class Person(private val app: TestFederation, val owner: FakeOwner) {
    val name get() = owner.userName
    private val me get() = owner.id

    suspend fun view(): Friends = app.friends.getFriends(GetFriendsRequest { accountId = me }).friends

    suspend fun send(to: String, invite: String? = null, keyId: String? = null): Friends = app.friends.sendRequest(SendRequestRequest {
        accountId = me
        this.to = address(to)
        invite?.let {
            this.invite = InviteTicket {
                code = it
                keyId?.let { id -> this.keyId = id }
            }
        }
    }).friends

    suspend fun cancel(id: String): Friends =
        app.friends.cancelRequest(CancelRequestRequest { accountId = me; requestId = id }).friends

    suspend fun cancelTo(name: String): Friends = cancel(view().sentRequests.single { it.address.userName == name }.id)

    suspend fun accept(id: String, keyId: String? = null): Friends = app.friends.acceptLetter(AcceptLetterRequest {
        accountId = me
        letterId = id
        keyId?.let { confirmedKeyId = it }
    }).friends

    suspend fun acceptFrom(name: String): Friends = accept(letterFrom(name))
    suspend fun decline(id: String): Friends =
        app.friends.declineLetter(DeclineLetterRequest { accountId = me; letterId = id }).friends

    suspend fun declineFrom(name: String): Friends = decline(letterFrom(name))
    private suspend fun letterFrom(name: String) = view().letters.single { it.address.userName == name }.id

    suspend fun remove(id: String): Friends = app.friends.removeFriend(RemoveFriendRequest { accountId = me; friendId = id }).friends
    suspend fun friendId(name: String): String = view().friends.single { it.address.userName == name }.id
    suspend fun removeFriend(name: String): Friends = remove(friendId(name))

    suspend fun confirmLock(id: String, keyId: String): Friends = app.friends.confirmNewLock(ConfirmNewLockRequest {
        accountId = me
        this.id = id
        confirmedKeyId = keyId
    }).friends

    suspend fun createInvite(): CreateInviteResponse = app.friends.createInvite(CreateInviteRequest { accountId = me })
    suspend fun invite(): String = createInvite().ticket.code

    suspend fun block(to: String): Friends = block(BlockTarget { kind = BlockTarget.Kind.Address(address(to)) })
    suspend fun blockDomain(domain: String): Friends = block(BlockTarget { kind = BlockTarget.Kind.Domain(domain) })
    private suspend fun block(target: BlockTarget): Friends =
        app.friends.addBlock(AddBlockRequest { accountId = me; this.target = target }).friends

    suspend fun unblock(id: String): Friends = app.friends.removeBlock(RemoveBlockRequest { accountId = me; blockId = id }).friends
    suspend fun unblockAll() = view().blocks.forEach { unblock(it.id) }

    suspend fun visit(friendId: String, version: ByteString? = null): List<ReadFriendLibraryResponse.Part> =
        app.visits.readFriendLibrary(ReadFriendLibraryRequest {
            accountId = me
            this.friendId = friendId
            version?.let { knownVersion = it }
        }).toList().map { checkNotNull(it.part) }

    suspend fun cover(friendId: String, itemId: String, size: SharedCoverSize? = null): List<ReadFriendCoverResponse.Part> =
        app.visits.readFriendCover(ReadFriendCoverRequest {
            accountId = me
            this.friendId = friendId
            this.itemId = itemId
            size?.let { this.size = it }
        }).toList().map { checkNotNull(it.part) }
}

fun address(text: String) = Address {
    userName = text.substringBefore('@')
    if ('@' in text) domain = text.substringAfter('@')
}

val Address.text: String get() = if (presence.hasDomain) "$userName@$domain" else userName

suspend fun befriend(first: Person, second: Person) {
    first.send(second.name)
    second.acceptFrom(first.name)
}

fun federationTest(
    domain: String? = null,
    mode: FederationMode = FederationMode.OPEN,
    configure: (FederationConfig) -> FederationConfig = { it },
    test: suspend TestFederation.() -> Unit,
) = TestFederation(domain, mode, configure = configure).use { runBlocking { it.test() } }

suspend fun assertStatus(code: GrpcStatusCode, call: suspend () -> Unit): String? {
    val status = assertFailsWith<GrpcStatusException> { call() }.status
    assertEquals(code, status.statusCode, status.description)
    return status.description
}

class TestClock(private var now: Instant = Instant.parse("2026-12-22T10:00:00Z")) : Clock {
    @Synchronized
    override fun now(): Instant = now

    @Synchronized
    fun advance(duration: Duration) {
        now += duration
    }
}
