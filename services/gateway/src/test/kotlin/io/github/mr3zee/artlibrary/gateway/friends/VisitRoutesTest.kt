package io.github.mr3zee.artlibrary.gateway.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.friends.VisitPage
import io.github.mr3zee.artlibrary.api.friends.VisitedCover
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.friends.VisitedRoom
import io.github.mr3zee.artlibrary.api.friends.VisitedShelf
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
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedOpinion
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.SharedShelf
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.FriendLibraryPage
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
import io.github.mr3zee.artlibrary.gateway.read
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.milliseconds
import kotlinx.coroutines.awaitCancellation
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

private const val FRIEND = "3b1c1e5e-0000-4000-8000-00000000f41e"
private val versionBytes = ByteArray(16) { (it - 5).toByte() }

/** [versionBytes] as base64url. */
private const val VERSION = "-_z9_v8AAQIDBAUGBwgJCg"

private fun page(vararg all: SharedItem, change: FriendLibraryPage.Builder.() -> Unit = {}) = ReadFriendLibraryResponse {
    result = ReadFriendLibraryResponse.Result.Page(FriendLibraryPage {
        version = ByteString(versionBytes)
        library = SharedLibraryHeader {
            ownerDisplayName = "Kim"
            itemCount = all.size
        }
        items = all.toList()
        change()
    })
}

private fun item(itemId: String) = SharedItem {
    id = itemId
    record = SharedItem.Record.Edition(SharedEdition { title = itemId })
}

private fun closed(why: RoomClosedReason) =
    ReadFriendLibraryResponse { result = ReadFriendLibraryResponse.Result.Closed(RoomClosed { reason = why }) }

class VisitRoutesTest {
    /** Answers the visits with [answers], one after the other. */
    private class FakeVisits(private vararg val answers: suspend () -> ReadFriendLibraryResponse) : VisitService by unused() {
        val requests = mutableListOf<ReadFriendLibraryRequest>()

        constructor(answer: ReadFriendLibraryResponse) : this({ answer })

        override suspend fun readFriendLibrary(message: ReadFriendLibraryRequest): ReadFriendLibraryResponse {
            assertEquals(ACCOUNT_ID, message.accountId)
            requests += message
            return answers[requests.size - 1]()
        }
    }

    private suspend fun HttpClient.visit(query: String = "") = get("/api/v1/friends/$FRIEND/library$query") { signedIn() }

    @Test
    fun returnsTheFirstPage() {
        val full = SharedItem {
            id = "i1"
            record = SharedItem.Record.Edition(SharedEdition {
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
            })
            status = SharedStatus { kind = SharedStatus.Kind.CustomStatusId("c1") }
            format = SharedBookFormat.EBOOK
            reads = listOf(
                SharedRead {
                    date = "2024"
                    ratingQuarters = 35
                    review = "Good"
                },
                SharedRead {},
            )
            opinion = SharedOpinion {
                ratingQuarters = 16
                review = "Slow"
            }
        }
        val visits = FakeVisits(page(full, item("i2")) {
            library = SharedLibraryHeader {
                ownerDisplayName = "Kim"
                shelves = listOf(
                    SharedShelf {
                        id = "s1"
                        name = "Shelf"
                        itemCount = 1
                    },
                )
                cart = SharedCart { itemCount = 5 }
                customStatuses = listOf(
                    SharedCustomStatus {
                        id = "c1"
                        name = "Lent"
                        color = "#445566"
                    },
                )
                itemCount = 6
            }
            nextPageToken = ByteString(-1, -2)
        })
        val cover = "/api/v1/friends/$FRIEND/items/i1/cover"
        val expected = VisitPage(
            version = VERSION,
            room = VisitedRoom(
                ownerDisplayName = "Kim",
                shelves = listOf(VisitedShelf("s1", "Shelf", 1)),
                cartItemCount = 5,
                itemCount = 6,
                customStatuses = listOf(CustomStatus("c1", "Lent", "#445566")),
            ),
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
                    reads = listOf(VisitedRead("2024", 35, "Good"), VisitedRead()),
                    opinion = VisitedOpinion(16, "Slow"),
                ),
                VisitedItem("i2", VisitedEdition("i2")),
            ),
            nextPage = "__4",
        )
        testGateway(visits = visits) {
            val response = client.visit()
            assertEquals(HttpStatusCode.OK, response.status)
            assertEquals(listOf("no-store"), response.headers.getAll(HttpHeaders.CacheControl))
            assertNull(response.headers[HttpHeaders.ETag])
            assertEquals(expected, response.read())
            // The own catalog has no check of the friendship.
            assertFalse("/covers/" in response.bodyAsText())
            assertEquals(FRIEND, visits.requests.single().friendId)
            assertNull(visits.requests.single().from)
        }
    }

    @Test
    fun returnsALaterPage() {
        val page = ReadFriendLibraryResponse {
            result = ReadFriendLibraryResponse.Result.Page(FriendLibraryPage {
                version = ByteString(versionBytes)
                firstItem = 7
                continuedReads = listOf(SharedRead { ratingQuarters = 12 })
                items = listOf(item("i8"))
                unknownItems = listOf(1)
            })
        }
        val visits = FakeVisits({ page }, { page }, { closed(RoomClosedReason.CHANGED) })
        testGateway(visits = visits) {
            val expected = VisitPage(
                VERSION, firstItem = 7, continuedReads = listOf(VisitedRead(ratingQuarters = 12)), items = listOf(VisitedItem("i8", VisitedEdition("i8"))),
                unknownItems = listOf(1),
            )
            assertEquals(expected, client.visit("?page=__4").read())
            // The page names its version, so another version has no effect.
            assertEquals(expected, client.visit("?page=__4&version=$VERSION").read())
            for (request in visits.requests) assertEquals(ReadFriendLibraryRequest.From.PageToken(ByteString(-1, -2)), request.from)
            // An unreadable page must not start a new visit.
            client.visit("?page=%20").assertError(HttpStatusCode.Conflict, ApiErrorCode.FRIEND_LIBRARY_CHANGED)
            assertEquals(ReadFriendLibraryRequest.From.PageToken(ByteString()), visits.requests.last().from)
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
                record = SharedItem.Record.Edition(SharedEdition {
                    title = "T"
                    sourceKey = SharedEditionKey {
                        source = SharedEditionSource.UNRECOGNIZED(99)
                        key = "k"
                    }
                })
            }
        }
        testGateway(visits = FakeVisits(page(*items.toTypedArray()))) {
            val page = client.visit().read<VisitPage>()
            assertEquals(List(3) { VisitedItem("i", VisitedEdition("T")) }, page.items)
            assertNull(page.room?.cartItemCount)
        }
    }

    @Test
    fun mapsAllKnownStatusesAndFormats() {
        val statuses = mapOf(
            SharedBuiltInStatus.UNREAD to BuiltInStatus.NOT_STARTED,
            SharedBuiltInStatus.READING to BuiltInStatus.IN_PROGRESS,
            SharedBuiltInStatus.READ to BuiltInStatus.FINISHED,
            SharedBuiltInStatus.POSTPONED to BuiltInStatus.POSTPONED,
            SharedBuiltInStatus.DROPPED to BuiltInStatus.DROPPED,
        )
        val formats = listOf(SharedBookFormat.PAPER, SharedBookFormat.EBOOK, SharedBookFormat.AUDIOBOOK)
        val items = statuses.keys.mapIndexed { index, value ->
            SharedItem {
                id = "i$index"
                record = SharedItem.Record.Edition(SharedEdition { title = "T" })
                status = SharedStatus { kind = SharedStatus.Kind.BuiltIn(value) }
                format = formats[index % 3]
            }
        }
        testGateway(visits = FakeVisits(page(*items.toTypedArray()))) {
            val visited = client.visit().read<VisitPage>().items
            assertEquals(statuses.values.map { StatusRef.BuiltIn(it) }, visited.map { it.status })
            assertEquals(items.indices.map { BookFormat.valueOf("${formats[it % 3]}") }, visited.map { it.format })
        }
    }

    @Test
    fun confirmsAnOpenRoom() {
        val same = suspend {
            ReadFriendLibraryResponse {
                result = ReadFriendLibraryResponse.Result.Page(FriendLibraryPage { version = ByteString(versionBytes); unchanged = true })
            }
        }
        val visits = FakeVisits(same, same, same)
        testGateway(visits = visits) {
            assertEquals(VisitPage(VERSION), client.visit("?version=$VERSION").read())
            assertEquals(ReadFriendLibraryRequest.From.KnownVersion(ByteString(versionBytes)), visits.requests.last().from)
            // An unreadable version is an unknown one.
            for (version in listOf("%20", "wr%C3%B6ng")) {
                assertEquals(HttpStatusCode.OK, client.visit("?version=$version").status)
                assertNull(visits.requests.last().from)
            }
        }
    }

    private val closedErrors = mapOf(
        RoomClosedReason.NOT_FRIENDS to (HttpStatusCode.NotFound to ApiErrorCode.NOT_FRIENDS),
        RoomClosedReason.PAUSED to (HttpStatusCode.Conflict to ApiErrorCode.FRIEND_PAUSED),
        RoomClosedReason.INCOMPATIBLE to (HttpStatusCode.Conflict to ApiErrorCode.FRIEND_INCOMPATIBLE),
        RoomClosedReason.TOO_LARGE to (HttpStatusCode.Conflict to ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE),
        RoomClosedReason.CHANGED to (HttpStatusCode.Conflict to ApiErrorCode.FRIEND_LIBRARY_CHANGED),
        RoomClosedReason.CHECKING_KEY to (HttpStatusCode.Conflict to ApiErrorCode.FRIEND_LOCK_CHECK),
        RoomClosedReason.OFFLINE to (HttpStatusCode.ServiceUnavailable to ApiErrorCode.FRIEND_OFFLINE),
        RoomClosedReason.UNSPECIFIED to (HttpStatusCode.ServiceUnavailable to ApiErrorCode.FRIEND_OFFLINE),
        RoomClosedReason.UNRECOGNIZED(99) to (HttpStatusCode.ServiceUnavailable to ApiErrorCode.FRIEND_OFFLINE),
    )

    @Test
    fun namesTheReasonOfAClosedRoom() {
        for ((reason, error) in closedErrors) testGateway(visits = FakeVisits(closed(reason))) {
            val response = client.visit()
            response.assertError(error.first, error.second)
            assertEquals(listOf("no-store"), response.headers.getAll(HttpHeaders.CacheControl))
        }
    }

    @Test
    fun limitsTheTime() {
        testGateway(visits = FakeVisits({ awaitCancellation() }), limits = TimeLimits(visit = 500.milliseconds)) {
            client.visit().assertError(HttpStatusCode.GatewayTimeout, ApiErrorCode.SERVICE_UNAVAILABLE)
        }
    }

    @Test
    fun reportsAFailureOfTheService() {
        val failures = mapOf(
            GrpcStatusCode.UNAVAILABLE to HttpStatusCode.ServiceUnavailable,
            GrpcStatusCode.DEADLINE_EXCEEDED to HttpStatusCode.GatewayTimeout,
        )
        for ((code, status) in failures) testGateway(visits = FakeVisits({ throw code.asException() })) {
            client.visit().assertError(status, ApiErrorCode.SERVICE_UNAVAILABLE)
        }
        testGateway(visits = FakeVisits(ReadFriendLibraryResponse {})) {
            client.visit().assertError(HttpStatusCode.InternalServerError, ApiErrorCode.INTERNAL)
        }
    }
}
