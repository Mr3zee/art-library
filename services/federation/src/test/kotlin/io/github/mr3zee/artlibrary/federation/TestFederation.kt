package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Game
import io.github.mr3zee.artlibrary.catalog.v1.Record
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.catalog.v1.Series
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.common.grpcServer
import io.github.mr3zee.artlibrary.common.refusal
import io.github.mr3zee.artlibrary.federation.grpc.withReads
import io.github.mr3zee.artlibrary.federation.instance.FederationMode
import io.github.mr3zee.artlibrary.federation.remote.INBOX_PLACES_OF_OWNER
import io.github.mr3zee.artlibrary.federation.remote.InstanceNetwork
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.Wing as LibraryWing
import io.github.mr3zee.artlibrary.friends.v1.AcceptLetterRequest
import io.github.mr3zee.artlibrary.friends.v1.AddBlockRequest
import io.github.mr3zee.artlibrary.friends.v1.Address
import io.github.mr3zee.artlibrary.friends.v1.BlockTarget
import io.github.mr3zee.artlibrary.friends.v1.CancelRequestRequest
import io.github.mr3zee.artlibrary.friends.v1.ConfirmNewLockRequest
import io.github.mr3zee.artlibrary.friends.v1.CreateInviteRequest
import io.github.mr3zee.artlibrary.friends.v1.CreateInviteResponse
import io.github.mr3zee.artlibrary.friends.v1.DeclineLetterRequest
import io.github.mr3zee.artlibrary.friends.v1.FriendLibraryPage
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
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.friends.v1.RevokeInviteRequest
import io.github.mr3zee.artlibrary.friends.v1.SendRequestRequest
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationResponse
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.sync.v1.ImportService
import io.opentelemetry.api.OpenTelemetry
import java.nio.file.Path
import java.sql.DriverManager
import java.sql.ResultSet
import kotlin.io.path.createTempDirectory
import kotlin.random.Random
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Instant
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

/**
 * The federation service with an empty database, fake services behind it, and a gRPC client for it.
 *
 * @param network the other instances. By default, none answers.
 * @param clock `null` for the real time
 * @param realNetwork replaces [network]
 * @param hasJobs without the jobs, the test calls [TestNetwork.settle]
 * @param equalTime a test of P-046 needs [EQUAL_TIME]
 */
class TestFederation internal constructor(
    domain: String? = null,
    mode: FederationMode = FederationMode.OPEN,
    clock: TestClock? = TestClock(),
    val telemetry: OpenTelemetry = OpenTelemetry.noop(),
    val database: DatabaseConfig = TestPostgres.createDatabase("federation"),
    internal val network: TestNetwork = TestNetwork(),
    val keyFile: Path = createTempDirectory("federation-test").resolve("instance.key"),
    hasJobs: Boolean = domain == null,
    val library: FakeLibrary = FakeLibrary(),
    realNetwork: InstanceNetwork? = null,
    equalTime: Duration = 5.milliseconds,
    inboxPlacesOfOwner: Int = INBOX_PLACES_OF_OWNER,
    configure: (FederationConfig) -> FederationConfig = { it },
) : AutoCloseable {
    private val testClock = clock
    val clock: TestClock get() = checkNotNull(testClock)
    val catalog = FakeCatalog()
    val records = FakeRecords()
    val imports = FakeImports()
    private val backends = grpcServer(LOOPBACK, 0, OpenTelemetry.noop()) {
        services {
            registerService<AccountService> { library.accountService }
            registerService<AccountAdministrationService> { library.administrationService }
            registerService<SharingService> { library.sharingService }
            registerService<CatalogService> { catalog }
            registerService<RecordService> { records }
            registerService<ImportService> { imports }
        }
    }.start()
    private val backendAddress = "$LOOPBACK:${backends.port}"
    val server = startFederation(
        configure(
            FederationConfig(
                GrpcServiceConfig(LOOPBACK, port = 0, database), backendAddress, backendAddress, domain, mode,
                keyFile = keyFile, externalPort = 0, syncAddress = backendAddress,
            ),
        ),
        telemetry,
        clock ?: Clock.System,
        realNetwork ?: network.of(domain.orEmpty()),
        FederationOptions(hasJobs, hasLoadLimit = false, Random(1), equalTime, inboxPlacesOfOwner),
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
    suspend fun revoke(id: String): Friends = app.friends.revokeInvite(RevokeInviteRequest { accountId = me; inviteId = id }).friends

    suspend fun block(to: String): Friends = block(BlockTarget { kind = BlockTarget.Kind.Address(address(to)) })
    suspend fun blockDomain(domain: String): Friends = block(BlockTarget { kind = BlockTarget.Kind.Domain(domain) })
    private suspend fun block(target: BlockTarget): Friends =
        app.friends.addBlock(AddBlockRequest { accountId = me; this.target = target }).friends

    suspend fun unblock(id: String): Friends = app.friends.removeBlock(RemoveBlockRequest { accountId = me; blockId = id }).friends
    suspend fun unblockAll() = view().blocks.forEach { unblock(it.id) }

    /** Reads one page. */
    suspend fun page(
        friendId: String, version: ByteString? = null, token: ByteString? = null, wing: Wing = Wing.BOOKS,
    ): ReadFriendLibraryResponse.Result {
        require(version == null || token == null)
        return checkNotNull(app.visits.readFriendLibrary(ReadFriendLibraryRequest {
            accountId = me
            this.friendId = friendId
            this.wing = wing
            version?.let { from = ReadFriendLibraryRequest.From.KnownVersion(it) }
            token?.let { from = ReadFriendLibraryRequest.From.PageToken(it) }
        }).result)
    }

    /** Reads all pages, up to the first failure. The web client also starts again after a change. */
    suspend fun visit(friendId: String, version: ByteString? = null, wing: Wing = Wing.BOOKS): VisitResult {
        val pages = mutableListOf<FriendLibraryPage>()
        var answer = page(friendId, version, wing = wing)
        while (true) {
            when (val result = answer) {
                is ReadFriendLibraryResponse.Result.Closed -> return VisitResult(pages, result.value.reason)
                is ReadFriendLibraryResponse.Result.Page -> {
                    pages += result.value
                    if (!result.value.presence.hasNextPageToken) return VisitResult(pages, null)
                    answer = page(friendId, token = result.value.nextPageToken, wing = wing)
                }
            }
        }
    }

    suspend fun cover(friendId: String, itemId: String, size: SharedCoverSize? = null): List<ReadFriendCoverResponse.Part> =
        app.visits.readFriendCover(ReadFriendCoverRequest {
            accountId = me
            this.friendId = friendId
            this.itemId = itemId
            size?.let { this.size = it }
        }).toList().map { checkNotNull(it.part) }
}

/** An owner with a book, a film, a series, and a game. The rooms of all three wings are open. */
class OwnerOfAllKinds(private val app: TestFederation, private val owner: FakeOwner) {
    val book = FakeBook()
    val film = FakeBook(kind = ItemKind.FILM)
    val series = FakeBook(kind = ItemKind.SERIES)
    val game = FakeBook(kind = ItemKind.GAME)

    init {
        owner.share(LibraryWing.BOOKS, LibraryWing.VIDEO, LibraryWing.GAMES)
        app.records.records[series.editionId] = FakeRecords.record(series.editionId, Record.Details.Series(Series { creators = listOf("Creator") }))
        app.records.records[game.editionId] = FakeRecords.record(game.editionId, Record.Details.Game(Game { developers = listOf("Studio") }))
        fill(Wing.BOOKS)
    }

    /** The fake library has the same items for each wing. So a test gives it the ones of the next visit. */
    fun fill(wing: Wing): List<FakeBook> {
        val items = when (wing) {
            Wing.VIDEO -> listOf(film, series)
            Wing.GAMES -> listOf(game)
            else -> listOf(book)
        }
        owner.setBooks { items }
        return items
    }
}

val ALL_WINGS = listOf(LibraryWing.BOOKS, LibraryWing.VIDEO, LibraryWing.GAMES)

/** @property reason `null` for a complete library */
class VisitResult(val pages: List<FriendLibraryPage>, private val reason: RoomClosedReason?) {
    val version: ByteString get() = pages.first().version
    val isUnchanged: Boolean get() = pages.single().unchanged

    /** All that the visitor sees. The tokens are different in each visit. */
    val content: String get() = pages.joinToString("\n") { it.withoutToken().toString() }

    fun closed(): RoomClosedReason? = reason

    fun header(): SharedLibraryHeader {
        assertTrue(pages.isNotEmpty(), "Closed: $reason")
        assertTrue(pages.first().presence.hasLibrary)
        return pages.first().library
    }

    /** The items with all their reads. */
    fun items(): List<SharedItem> {
        assertEquals(null, reason)
        val items = mutableListOf<SharedItem>()
        for (page in pages) {
            assertEquals(items.size, page.firstItem)
            if (page.continuedReads.isNotEmpty()) items += items.removeLast().let { it.withReads(it.reads + page.continuedReads) }
            items += page.items
        }
        return items
    }
}

fun FriendLibraryPage.withoutToken() = FriendLibraryPage {
    val page = this@withoutToken
    version = page.version
    unchanged = page.unchanged
    if (page.presence.hasLibrary) library = page.library
    firstItem = page.firstItem
    continuedReads = page.continuedReads
    items = page.items
    unknownItems = page.unknownItems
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
    equalTime: Duration = 5.milliseconds,
    library: FakeLibrary = FakeLibrary(),
    configure: (FederationConfig) -> FederationConfig = { it },
    test: suspend TestFederation.() -> Unit,
) = TestFederation(domain, mode, equalTime = equalTime, library = library, configure = configure).use { runBlocking { it.test() } }

suspend fun assertStatus(code: GrpcStatusCode, call: suspend () -> Unit): String? {
    val status = assertFailsWith<GrpcStatusException> { call() }.status
    assertEquals(code, status.statusCode, status.description)
    return status.description
}

/** Checks the reason too, because the app makes its text from it. */
suspend fun assertRefused(code: GrpcStatusCode, reason: RefusalReason, call: suspend () -> Unit): String? {
    val exception = assertFailsWith<GrpcStatusException> { call() }
    assertEquals(code to reason, exception.status.statusCode to exception.refusal.reason, exception.status.description)
    return exception.status.description
}

class TestClock(private var now: Instant = Instant.parse("2026-12-22T10:00:00Z")) : Clock {
    @Synchronized
    override fun now(): Instant = now

    @Synchronized
    fun advance(duration: Duration) {
        now += duration
    }
}

/** `null` for a film, a series, or a game. */
internal val SharedItem.edition: SharedEdition? get() = (record as? SharedItem.Record.Edition)?.value
