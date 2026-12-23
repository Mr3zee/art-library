package io.github.mr3zee.artlibrary.gateway.friends

import ch.qos.logback.classic.Level
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.friends.VisitResponse
import io.github.mr3zee.artlibrary.api.friends.VisitedCover
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.friends.VisitedSourceKey
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedBookFormat
import io.github.mr3zee.artlibrary.federation.v1.SharedBuiltInStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedCart
import io.github.mr3zee.artlibrary.federation.v1.SharedCover
import io.github.mr3zee.artlibrary.federation.v1.SharedCustomStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionKey
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionSource
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryBatch
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.SharedShelf
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryResponse
import io.github.mr3zee.artlibrary.friends.v1.RoomClosed
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.TimeLimits
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.loggedEvents
import io.github.mr3zee.artlibrary.gateway.read
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.opentelemetry.sdk.OpenTelemetrySdk
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter
import io.opentelemetry.sdk.trace.SdkTracerProvider
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.flow
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds

internal typealias RoomStream = suspend FlowCollector<ReadFriendLibraryResponse>.() -> Unit

private const val FRIEND = "3b1c1e5e-0000-4000-8000-00000000f41e"
private val versionBytes = ByteArray(16) { (it - 5).toByte() }

/** [versionBytes] as base64url. */
private const val VERSION = "-_z9_v8AAQIDBAUGBwgJCg"

private fun header(count: Int = 0, isUnchanged: Boolean = false) = ReadFriendLibraryResponse {
    part = ReadFriendLibraryResponse.Part.Header(
        SharedLibraryHeader {
            ownerDisplayName = "Kim"
            itemCount = count
            version = ByteString(versionBytes)
            unchanged = isUnchanged
        },
    )
}

private fun batch(vararg all: SharedItem) = ReadFriendLibraryResponse {
    part = ReadFriendLibraryResponse.Part.Batch(SharedLibraryBatch { items = all.toList() })
}

private fun item(itemId: String) = SharedItem {
    id = itemId
    edition = SharedEdition { title = itemId }
}

private fun closed(why: RoomClosedReason) =
    ReadFriendLibraryResponse { part = ReadFriendLibraryResponse.Part.Closed(RoomClosed { reason = why }) }

class VisitRoutesTest {
    /** Answers the visits with [streams], one after the other. */
    private class FakeVisits(private vararg val streams: RoomStream) : VisitService by unused() {
        val requests = mutableListOf<ReadFriendLibraryRequest>()

        override fun readFriendLibrary(message: ReadFriendLibraryRequest): Flow<ReadFriendLibraryResponse> {
            assertEquals(ACCOUNT_ID, message.accountId)
            requests += message
            return flow(streams[requests.size - 1])
        }
    }

    private suspend fun HttpClient.visit(query: String = "") = get("/api/v1/friends/$FRIEND/library$query") { signedIn() }

    @Test
    fun returnsTheCompleteRoom() {
        val full = SharedItem {
            id = "i1"
            edition = SharedEdition {
                sourceKey = SharedEditionKey {
                    source = SharedEditionSource.OPEN_LIBRARY
                    key = "OL1M"
                }
                title = "Title"
                subtitle = "Subtitle"
                authors = listOf("A", "B")
                publisher = "P"
                publishDate = "2015-03"
                isbn13 = "9780140328721"
                pageCount = 90
                heightMm = 1
                widthMm = 2
                thicknessMm = 3
                language = "en"
                cover = SharedCover {
                    width = 10
                    height = 20
                    dominantColors = listOf("#112233")
                }
            }
            status = SharedStatus { kind = SharedStatus.Kind.CustomStatusId("c1") }
            format = SharedBookFormat.EBOOK
            reads = listOf(
                SharedRead {
                    date = "2024"
                    rating = 7
                    review = "Good"
                },
                SharedRead {},
            )
        }
        val visits = FakeVisits({
            emit(
                ReadFriendLibraryResponse {
                    part = ReadFriendLibraryResponse.Part.Header(
                        SharedLibraryHeader {
                            ownerDisplayName = "Kim"
                            shelves = listOf(
                                SharedShelf {
                                    id = "s1"
                                    name = "Shelf"
                                    itemIds = listOf("i1")
                                },
                            )
                            cart = SharedCart { itemIds = listOf("i2") }
                            customStatuses = listOf(
                                SharedCustomStatus {
                                    id = "c1"
                                    name = "Lent"
                                    color = "#445566"
                                },
                            )
                            itemCount = 2
                            version = ByteString(versionBytes)
                        },
                    )
                },
            )
            emit(batch(full))
            emit(batch(item("i2")))
        })
        val cover = "/api/v1/friends/$FRIEND/items/i1/cover"
        val expected = VisitedLibrary(
            ownerDisplayName = "Kim",
            shelves = listOf(Shelf("s1", "Shelf", listOf("i1"))),
            cart = listOf("i2"),
            items = listOf(
                VisitedItem(
                    id = "i1",
                    edition = VisitedEdition(
                        title = "Title",
                        subtitle = "Subtitle",
                        authors = listOf("A", "B"),
                        publisher = "P",
                        publishDate = "2015-03",
                        pageCount = 90,
                        language = "en",
                        heightMm = 1,
                        widthMm = 2,
                        thicknessMm = 3,
                        isbn13 = "9780140328721",
                        cover = VisitedCover(10, 20, listOf("#112233"), "$cover?size=small", "$cover?size=medium", cover),
                        sourceKey = VisitedSourceKey(BookSource.OPEN_LIBRARY, "OL1M"),
                    ),
                    status = StatusRef.Custom("c1"),
                    format = BookFormat.EBOOK,
                    reads = listOf(VisitedRead("2024", 7, "Good"), VisitedRead()),
                ),
                VisitedItem("i2", VisitedEdition("i2")),
            ),
            customStatuses = listOf(CustomStatus("c1", "Lent", "#445566")),
        )
        testGateway(visits = visits) {
            val response = client.visit()
            assertEquals(HttpStatusCode.OK, response.status)
            assertEquals(listOf("no-store"), response.headers.getAll(HttpHeaders.CacheControl))
            assertNull(response.headers[HttpHeaders.ETag])
            assertEquals(VisitResponse(VERSION, expected), response.read())
            // The own catalog has no check of the friendship.
            assertFalse("/covers/" in response.bodyAsText())
            assertEquals(FRIEND, visits.requests.single().friendId)
            assertFalse(visits.requests.single().presence.hasKnownVersion)
        }
    }

    /** A newer instance can send values that this one doesn't know. */
    @Test
    fun readsUnknownValuesAsNotSet() {
        val statuses = listOf(
            SharedStatus {}, SharedStatus { kind = SharedStatus.Kind.BuiltIn(SharedBuiltInStatus.UNRECOGNIZED(99)) },
            SharedStatus { kind = SharedStatus.Kind.BuiltIn(SharedBuiltInStatus.UNSPECIFIED) },
        )
        val items = statuses.map { value ->
            SharedItem {
                id = "i"
                status = value
                format = SharedBookFormat.UNRECOGNIZED(99)
                edition = SharedEdition {
                    title = "T"
                    sourceKey = SharedEditionKey {
                        source = SharedEditionSource.UNRECOGNIZED(99)
                        key = "k"
                    }
                }
            }
        }
        testGateway(visits = FakeVisits({
            emit(header(items.size))
            emit(batch(*items.toTypedArray()))
        })) {
            val library = checkNotNull(client.visit().read<VisitResponse>().library)
            assertEquals(List(3) { VisitedItem("i", VisitedEdition("T")) }, library.items)
            assertNull(library.cart)
        }
    }

    @Test
    fun mapsAllKnownStatusesAndFormats() {
        val statuses = listOf(
            SharedBuiltInStatus.UNREAD, SharedBuiltInStatus.READING, SharedBuiltInStatus.READ,
            SharedBuiltInStatus.POSTPONED, SharedBuiltInStatus.DROPPED,
        )
        val formats = listOf(SharedBookFormat.PAPER, SharedBookFormat.EBOOK, SharedBookFormat.AUDIOBOOK)
        val items = statuses.mapIndexed { index, value ->
            SharedItem {
                id = "i$index"
                edition = SharedEdition { title = "T" }
                status = SharedStatus { kind = SharedStatus.Kind.BuiltIn(value) }
                format = formats[index % 3]
            }
        }
        testGateway(visits = FakeVisits({
            emit(header(items.size))
            emit(batch(*items.toTypedArray()))
        })) {
            val visited = checkNotNull(client.visit().read<VisitResponse>().library).items
            assertEquals(statuses.map { StatusRef.BuiltIn(BuiltInStatus.valueOf("$it")) }, visited.map { it.status })
            assertEquals(statuses.indices.map { BookFormat.valueOf("${formats[it % 3]}") }, visited.map { it.format })
        }
    }

    @Test
    fun confirmsAnOpenRoom() {
        val same: RoomStream = { emit(header(isUnchanged = true)) }
        val visits = FakeVisits(same, same, same)
        testGateway(visits = visits) {
            assertEquals("""{"version":"$VERSION","library":null}""", client.visit("?version=$VERSION").bodyAsText())
            assertEquals(ByteString(versionBytes), visits.requests.last().knownVersion)
            // An unreadable version is an unknown one.
            for (version in listOf("%20", "wr%C3%B6ng")) {
                assertEquals(HttpStatusCode.OK, client.visit("?version=$version").status)
                assertFalse(visits.requests.last().presence.hasKnownVersion)
            }
        }
    }

    private val closedErrors = mapOf(
        RoomClosedReason.NOT_FRIENDS to (HttpStatusCode.NotFound to ApiErrorCode.NOT_FRIENDS),
        RoomClosedReason.PAUSED to (HttpStatusCode.Conflict to ApiErrorCode.FRIEND_PAUSED),
        RoomClosedReason.INCOMPATIBLE to (HttpStatusCode.Conflict to ApiErrorCode.FRIEND_INCOMPATIBLE),
        RoomClosedReason.TOO_LARGE to (HttpStatusCode.Conflict to ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE),
        RoomClosedReason.OFFLINE to (HttpStatusCode.ServiceUnavailable to ApiErrorCode.FRIEND_OFFLINE),
        RoomClosedReason.UNSPECIFIED to (HttpStatusCode.ServiceUnavailable to ApiErrorCode.FRIEND_OFFLINE),
        RoomClosedReason.UNRECOGNIZED(99) to (HttpStatusCode.ServiceUnavailable to ApiErrorCode.FRIEND_OFFLINE),
    )

    @Test
    fun closesTheRoomAtAnyMoment() {
        for ((reason, error) in closedErrors) {
            val streams = listOf<RoomStream>(
                { emit(closed(reason)) },
                {
                    emit(header(1))
                    emit(batch(item("i1")))
                    emit(closed(reason))
                },
            )
            for (stream in streams) testGateway(visits = FakeVisits(stream)) {
                val response = client.visit()
                response.assertError(error.first, error.second)
                assertEquals(listOf("no-store"), response.headers.getAll(HttpHeaders.CacheControl))
                assertFalse("i1" in response.bodyAsText() || "Kim" in response.bodyAsText())
            }
        }
    }

    private val changed: RoomStream = {
        emit(header(2))
        emit(batch(item("old")))
        emit(closed(RoomClosedReason.CHANGED))
    }

    @Test
    fun readsAgainAfterAChange() {
        val visits = FakeVisits(changed, {
            emit(header(1))
            emit(batch(item("new")))
        })
        testGateway(visits = visits) {
            val library = client.visit("?version=$VERSION").read<VisitResponse>().library
            assertEquals(listOf("new"), library?.items?.map { it.id })
            assertEquals(List(2) { ByteString(versionBytes) }, visits.requests.map { it.knownVersion })
        }
        testGateway(visits = FakeVisits(changed, { emit(closed(RoomClosedReason.NOT_FRIENDS)) })) {
            client.visit().assertError(HttpStatusCode.NotFound, ApiErrorCode.NOT_FRIENDS)
        }
        testGateway(visits = FakeVisits(changed, changed)) {
            client.visit().assertError(HttpStatusCode.ServiceUnavailable, ApiErrorCode.FRIEND_OFFLINE)
        }
    }

    @Test
    fun limitsTheCompleteStream() {
        val slow: RoomStream = {
            emit(header(1))
            awaitCancellation()
        }
        val limits = TimeLimits(visit = 500.milliseconds)
        testGateway(visits = FakeVisits(slow), limits = limits) {
            client.visit().assertError(HttpStatusCode.GatewayTimeout, ApiErrorCode.SERVICE_UNAVAILABLE)
        }
        testGateway(visits = FakeVisits(changed, slow), limits = limits) {
            client.visit().assertError(HttpStatusCode.ServiceUnavailable, ApiErrorCode.FRIEND_OFFLINE)
        }
    }

    @Test
    fun rejectsStreamsWithoutAnEnd() {
        val failures = mapOf(
            GrpcStatusCode.UNAVAILABLE to HttpStatusCode.ServiceUnavailable,
            GrpcStatusCode.DEADLINE_EXCEEDED to HttpStatusCode.GatewayTimeout,
        )
        for ((code, status) in failures) testGateway(visits = FakeVisits({
            emit(header(1))
            emit(batch(item("i1")))
            throw code.asException()
        })) { client.visit().assertError(status, ApiErrorCode.SERVICE_UNAVAILABLE) }

        val wrong = listOf<RoomStream>({}, { emit(header(2)); emit(batch(item("i1"))) }, { emit(batch(item("i1"))) })
        for (stream in wrong) testGateway(visits = FakeVisits(stream)) {
            client.visit().assertError(HttpStatusCode.InternalServerError, ApiErrorCode.INTERNAL)
        }
    }

    /** P-049: the time and the friend together show a visit. */
    @Test
    fun logsAndTracesHaveNoFriend() {
        val spans = InMemorySpanExporter.create()
        val provider = SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(spans)).build()
        val telemetry = OpenTelemetrySdk.builder().setTracerProvider(provider).build()
        val events = loggedEvents {
            val streams = arrayOf<RoomStream>(
                { emit(header()) }, { emit(closed(RoomClosedReason.OFFLINE)) }, { throw GrpcStatusCode.UNAVAILABLE.asException() }, {},
            )
            testGateway(visits = FakeVisits(*streams), telemetry = telemetry) {
                repeat(streams.size) { client.visit() }
                client.get("/api/v1/health")
            }
        }
        val lines = events.filter { it.level.isGreaterOrEqual(Level.INFO) }.map { it.formattedMessage + it.throwableProxy?.message }
        assertTrue(lines.any { "/api/v1/friends/..." in it }, "$lines")
        assertEquals(emptyList(), lines.filter { FRIEND in it })
        assertEquals(5, spans.finishedSpanItems.size)
        assertEquals(emptyList(), spans.finishedSpanItems.map { "$it" }.filter { FRIEND in it })
        assertTrue(spans.finishedSpanItems.any { "/api/v1/health" in "${it.attributes}" })
    }
}
