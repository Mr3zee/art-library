package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.common.federation.FederationException
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.federation.grpc.CatalogRecords
import io.github.mr3zee.artlibrary.federation.grpc.InstanceWings
import io.github.mr3zee.artlibrary.federation.grpc.OwnLibraries
import io.github.mr3zee.artlibrary.federation.grpc.PageTokens
import io.github.mr3zee.artlibrary.federation.grpc.Places
import io.github.mr3zee.artlibrary.federation.grpc.VisitMemory
import io.github.mr3zee.artlibrary.federation.grpc.VisitServiceImpl
import io.github.mr3zee.artlibrary.federation.remote.ReadLimits
import io.github.mr3zee.artlibrary.federation.remote.SharedLibraryServiceImpl
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedPageStart
import io.github.mr3zee.artlibrary.federation.v1.Wing
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.friends.v1.FriendLibraryPage
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryRequest
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.library.LibraryConfig
import io.github.mr3zee.artlibrary.library.startLibrary
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.GetSharedOutlineRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterResponse
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.SetItemHiddenRequest
import io.github.mr3zee.artlibrary.library.v1.SetPrivateNotesRequest
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.SharingSwitches
import io.github.mr3zee.artlibrary.library.v1.UpdateSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import java.sql.DriverManager
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds
import kotlin.uuid.Uuid
import kotlinx.coroutines.flow.toList
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.withService

/** The reads of another instance with the real `library` service and its database. */
class RealLibraryTest {
    /** Bob is a friend of the owner on the same instance. */
    private class LocalVisit(private val visits: VisitService, private val bob: Person, private val friend: String) {
        suspend fun page(token: ByteString?): FriendLibraryPage = visits.readFriendLibrary(ReadFriendLibraryRequest {
            accountId = bob.owner.id
            friendId = friend
            wing = Wing.BOOKS
            token?.let { from = ReadFriendLibraryRequest.From.PageToken(it) }
        }).result!!.page()
    }

    private class Visit(val shared: SharedLibraryServiceImpl, val sharing: SharingService, val eve: Stranger, val id: Uuid, val account: String, private val library: LibraryService, private val local: LocalVisit) {
        val outlines = AtomicInteger()
        val editions = AtomicInteger()

        /** Runs before each comparison of the sharing counter. */
        var beforeCounter: suspend () -> Unit = {}

        suspend fun page(token: ByteString?): SharedPageStart {
            val request = ReadSharedLibraryRequest {
                friendshipId = ByteString(id.toByteArray())
                readerUserName = "eve"
                token?.let { pageToken = it }
                wing = Wing.BOOKS
            }
            val first = shared.readLibrary(eve.caller, request).toList().first()
            return assertIs<ReadSharedLibraryResponse.Part.Start>(first.part).value
        }

        /** Uses [token] [count] times, and returns the number of each result. */
        suspend fun results(token: ByteString, count: Int): Map<FederationError?, Int> {
            outlines.set(0)
            editions.set(0)
            return List(count) {
                try {
                    page(token)
                    null
                } catch (e: FederationException) {
                    e.error
                }
            }.groupingBy { it }.eachCount()
        }

        /** All parts of the page after [token] for a friend on another instance. A token has a random part, so only its size counts. */
        suspend fun remoteAnswer(token: ByteString?): List<Any?> {
            val request = ReadSharedLibraryRequest {
                friendshipId = ByteString(id.toByteArray())
                readerUserName = "eve"
                token?.let { pageToken = it }
                wing = Wing.BOOKS
            }
            val parts = try {
                shared.readLibrary(eve.caller, request).toList().map { it.part }
            } catch (e: FederationException) {
                return listOf(e.error, e.retryAfter)
            }
            val start = assertIs<ReadSharedLibraryResponse.Part.Start>(parts.first()).value
            return listOf(start.version, start.unchanged, start.presence.hasLibrary, start.library, start.firstItem, start.nextPageToken.size) + parts.drop(1)
        }

        /** The same for a friend on this instance. */
        suspend fun localAnswer(token: ByteString?): List<Any?> = local.page(token).let {
            listOf(it.version, it.unchanged, it.presence.hasLibrary, it.library, it.firstItem, it.nextPageToken.size, it.continuedReads, it.items)
        }

        suspend fun localToken(): ByteString = local.page(null).nextPageToken

        suspend fun setPrivateNotes(item: String, text: String?) {
            library.setPrivateNotes(SetPrivateNotesRequest {
                accountId = account
                itemId = item
                text?.let { privateNotes = it }
            })
        }

        /** The friend can't see it, but the sharing counter changes. */
        suspend fun changeNothingVisible() {
            sharing.updateSharingSettings(UpdateSharingSettingsRequest {
                accountId = account
                switches = SharingSwitches {
                    showRatings = true
                    showDates = true
                    showReviews = true
                    showWishlist = true
                    showProgress = true
                }
            })
        }

        suspend fun hide(item: String) {
            sharing.setItemHidden(SetItemHiddenRequest {
                accountId = account
                itemId = item
                hidden = true
            })
        }
    }

    private fun test(block: suspend Visit.(items: List<String>) -> Unit) = federationTest(domain = "b.example") {
        val ann = person("ann")
        val bob = person("bob")
        befriend(ann, bob)
        val eve = Stranger(this, "evil.example")
        val id = eve.befriend(ann)
        val database = TestPostgres.createDatabase("library")
        startLibrary(LibraryConfig(GrpcServiceConfig(LOOPBACK, port = 0, database)), OpenTelemetry.noop()).use { library ->
            val client = grpcClient("$LOOPBACK:${library.port}", OpenTelemetry.noop())
            try {
                val items = List(1_200) { Uuid.random().toString() }
                DriverManager.getConnection(database.jdbcUrl, database.user, database.password).use { connection ->
                    connection.createStatement().execute(insertLibrary(ann.owner.id, items))
                }
                val sharing = client.withService<SharingService>()
                lateinit var visit: Visit
                val countingLibrary = object : SharingService by sharing {
                    override suspend fun getSharedOutline(message: GetSharedOutlineRequest) =
                        sharing.getSharedOutline(message).also { visit.outlines.incrementAndGet() }

                    override suspend fun getSharingCounter(message: GetSharingCounterRequest): GetSharingCounterResponse {
                        visit.beforeCounter()
                        return sharing.getSharingCounter(message)
                    }
                }
                val countingCatalog = object : CatalogService by catalog {
                    override suspend fun getEditions(message: GetEditionsRequest) =
                        catalog.getEditions(message).also { visit.editions.addAndGet(message.ids.size) }
                }
                val memory = VisitMemory(64, 64, 1.seconds) { throw FederationException(FederationError.RATE_LIMITED) }
                val libraries = OwnLibraries(countingLibrary, CatalogRecords(countingCatalog, client.withService<RecordService>()), InstanceWings(client.withService<AccountService>()))
                val shared = SharedLibraryServiceImpl(contact.messages, libraries, memory, PageTokens())
                val places = Places(perKey = 1, 1.seconds) { throw FederationException(FederationError.RATE_LIMITED) }
                val visits = VisitServiceImpl(server.friends, libraries, remote = null, places, memory, PageTokens(), places)
                val local = LocalVisit(visits, bob, bob.friendId("ann"))
                visit = Visit(shared, sharing, eve, id, ann.owner.id, client.withService<LibraryService>(), local)
                visit.block(items)
            } finally {
                client.shutdownNow()
            }
        }
    }

    private fun insertLibrary(account: String, items: List<String>): String {
        val shelf = Uuid.random()
        val rows = items.withIndex().joinToString { (index, id) -> "('$id', '$account', 'BOOKS', 'BOOK', '${Uuid.random()}', '$shelf', $index, 'FINISHED', now())" }
        return """
            INSERT INTO account (id, user_name, display_name, password_hash, role, created_at, sharing_reviewed)
                VALUES ('$account', 'ann', 'Ann', 'x', 'MEMBER', now(), true);
            INSERT INTO wing_state (account_id, wing, position, is_shared) VALUES ('$account', 'BOOKS', 0, true);
            INSERT INTO shelf (id, account_id, wing, name, position) VALUES ('$shelf', '$account', 'BOOKS', 'S', 0);
            INSERT INTO item (id, account_id, wing, kind, record_id, shelf_id, position, built_in_status, added_at) VALUES $rows
        """.trimIndent()
    }

    /** A friend can keep the token of a page. After a change of the owner, each use of it needs the complete outline. */
    @Test
    fun anOldTokenStartsOnlyAFewExpensiveReads() = test { items ->
        assertEquals(30, ReadLimits.COMPARISONS)
        val token = page(null).nextPageToken
        assertEquals(mapOf<FederationError?, Int>(null to 100), results(token, 100))
        assertEquals(0, outlines.get())

        changeNothingVisible()
        assertEquals(mapOf<FederationError?, Int>(null to 25), results(token, 25))
        assertEquals(25, outlines.get())
        // The new token has the new counter, so an honest visit continues without a comparison.
        val next = page(null).nextPageToken
        assertEquals(mapOf<FederationError?, Int>(null to 40), results(next, 40))
        assertEquals(0, outlines.get())

        // A visible change also reads all editions.
        hide(items.last())
        assertEquals(mapOf<FederationError?, Int>(FederationError.ABORTED to 5, FederationError.RATE_LIMITED to 95), results(token, 100))
        assertEquals(5, outlines.get())
        assertEquals(5 * (items.size - 1), editions.get())
        // The first pages have their own limit.
        assertEquals(items.size - 1, page(null).library.itemCount)
    }

    /** The owner changes the library after the read of the items, so only the checks of the counter find it. */
    @Test
    fun aChangeDuringAPageCountsToo() = test {
        val token = page(null).nextPageToken
        beforeCounter = ::changeNothingVisible
        val results = results(token, 40)
        assertTrue(results.getValue(FederationError.RATE_LIMITED) >= 20, "$results")
        assertEquals(30, outlines.get())
    }

    /** A token from before the change gives a token from after it. */
    @Test
    fun anHonestVisitNeedsOneComparisonForEachChange() = test { items ->
        var start = page(null)
        var pages = 1
        outlines.set(0)
        changeNothingVisible()
        while (start.presence.hasNextPageToken) {
            start = page(start.nextPageToken)
            pages++
        }
        assertEquals(3, pages)
        assertEquals(1, outlines.get())
        assertTrue(start.firstItem in 1 until items.size)
    }

    /**
     * A friend repeats each page while the owner writes private notes. The answers are the same, and no comparison runs, so its limit and its
     * time show nothing.
     */
    @Test
    fun privateNotesChangeNothingForAFriendWhoRepeatsAPage() = test { items ->
        val remoteToken = page(null).nextPageToken
        val localToken = localToken()
        suspend fun answers(): List<List<Any?>> {
            outlines.set(0)
            // All 100 answers to one token are the same. The memory has space for one of them, and not for all.
            val later = listOf<suspend () -> List<Any?>>({ remoteAnswer(remoteToken) }, { localAnswer(localToken) }).map { ask ->
                ask().also { first -> repeat(99) { assertEquals(first, ask()) } }
            }
            assertEquals(0, outlines.get())
            return later + listOf(remoteAnswer(null), localAnswer(null))
        }

        val before = answers()
        // Each page has its items, so no answer is an error.
        assertTrue(before.all { it.size > 6 })
        for (text in listOf("Bob has it", "x".repeat(10_000), null)) {
            setPrivateNotes(items.first(), text)
            setPrivateNotes(items.last(), text)
            assertEquals(before, answers())
        }

        // The friend still has all comparisons.
        changeNothingVisible()
        val all = ReadLimits.COMPARISONS
        assertEquals(mapOf<FederationError?, Int>(null to all, FederationError.RATE_LIMITED to 100 - all), results(remoteToken, 100))
    }
}
