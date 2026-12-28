package io.github.mr3zee.artlibrary.gateway.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.friends.VisitPage
import io.github.mr3zee.artlibrary.api.friends.VisitedCover
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedMedia
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedPose
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.friends.VisitedRoom
import io.github.mr3zee.artlibrary.api.friends.VisitedSeason
import io.github.mr3zee.artlibrary.api.friends.VisitedShelf
import io.github.mr3zee.artlibrary.api.friends.VisitedSourceKey
import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.FrontCrop
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.federation.v1.SharedBookFormat
import io.github.mr3zee.artlibrary.federation.v1.SharedBuiltInStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedCart
import io.github.mr3zee.artlibrary.federation.v1.SharedCopy
import io.github.mr3zee.artlibrary.federation.v1.SharedCover
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverCrop
import io.github.mr3zee.artlibrary.federation.v1.SharedFrontCrop
import io.github.mr3zee.artlibrary.federation.v1.SharedCustomStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionKey
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionSource
import io.github.mr3zee.artlibrary.federation.v1.SharedFilm
import io.github.mr3zee.artlibrary.federation.v1.SharedGame
import io.github.mr3zee.artlibrary.federation.v1.SharedGameCopy
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedOpinion
import io.github.mr3zee.artlibrary.federation.v1.SharedOwnPlatform
import io.github.mr3zee.artlibrary.federation.v1.SharedPlayExtent
import io.github.mr3zee.artlibrary.federation.v1.SharedPose
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.SharedSeason
import io.github.mr3zee.artlibrary.federation.v1.SharedSeries
import io.github.mr3zee.artlibrary.federation.v1.SharedSeriesSeason
import io.github.mr3zee.artlibrary.federation.v1.SharedShelf
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedVenue
import io.github.mr3zee.artlibrary.federation.v1.SharedVideoMedium
import io.github.mr3zee.artlibrary.federation.v1.SharedWork
import io.github.mr3zee.artlibrary.federation.v1.Wing as SharedWing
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

private fun item(itemId: String, change: SharedItem.Builder.() -> Unit = {}) = SharedItem {
    id = itemId
    change()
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

    private suspend fun HttpClient.visit(query: String = "", wing: String = "BOOKS") = get("/api/v1/friends/$FRIEND/library?wing=$wing$query") { signedIn() }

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
        val visits = FakeVisits(page(full, item("i2") { tray = 3 }) {
            library = SharedLibraryHeader {
                ownerDisplayName = "Kim"
                wings = listOf(SharedWing.BOOKS, SharedWing.UNRECOGNIZED(9), SharedWing.GAMES)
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
                wings = listOf(Wing.BOOKS, Wing.GAMES),
                shelves = listOf(VisitedShelf("s1", "Shelf", 1)),
                cartItemCount = 5,
                itemCount = 6,
                customStatuses = listOf(CustomStatus("c1", "Lent", "#445566")),
            ),
            items = listOf(
                VisitedItem(
                    id = "i1",
                    record = VisitedEdition(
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
                VisitedItem("i2", VisitedEdition("i2"), tray = 3),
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
            assertEquals(SharedWing.BOOKS, visits.requests.single().wing)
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
            assertEquals(expected, client.visit("&page=__4").read())
            // The page names its version, so another version has no effect.
            assertEquals(expected, client.visit("&page=__4&version=$VERSION").read())
            for (request in visits.requests) assertEquals(ReadFriendLibraryRequest.From.PageToken(ByteString(-1, -2)), request.from)
            // An unreadable page must not start a new visit.
            client.visit("&page=%20").assertError(HttpStatusCode.Conflict, ApiErrorCode.FRIEND_LIBRARY_CHANGED)
            assertEquals(ReadFriendLibraryRequest.From.PageToken(ByteString()), visits.requests.last().from)
        }
    }

    /** `federation` answers an unknown wing as one that the friend doesn't show. So the gateway asks for it too. */
    @Test
    fun asksForTheWingInTheQuery() {
        val expected = mapOf("BOOKS" to SharedWing.BOOKS, "VIDEO" to SharedWing.VIDEO, "GAMES" to SharedWing.GAMES, "MUSIC" to SharedWing.UNSPECIFIED, "" to SharedWing.UNSPECIFIED)
        val empty = suspend { page() }
        val visits = FakeVisits(*Array(expected.size) { empty })
        testGateway(visits = visits) {
            val answers = expected.keys.map { client.visit(wing = it).bodyAsText() }
            assertEquals(expected.values.toList(), visits.requests.map { it.wing })
            assertEquals(1, answers.toSet().size)
        }
    }

    /** Each fact of a film, a series, and a game, in the order of the contract. */
    @Test
    fun returnsTheRecordsAndFactsOfEachKind() {
        val shownWork = SharedWork {
            title = "Title"
            people = listOf("A", "B")
            year = 1984
            cover = SharedCover { width = 10; height = 20; dominantColors = listOf("#112233") }
        }
        val disc = SharedGameCopy { platform = "PLAYSTATION_4"; caseFamily = "BLU_RAY_CASE" }
        val own = SharedGameCopy { platform = "OTHER"; caseFamily = "OTHER"; ownPlatform = SharedOwnPlatform { name = "Vectrex"; code = "VX" } }
        val film = SharedItem {
            id = "i1"
            record = SharedItem.Record.Film(SharedFilm { work = shownWork; runtimeMinutes = 116 })
            pose = SharedPose.LYING
            standingCrop = SharedCoverCrop { left = 1; top = 2; height = 3 }
            posterCrop = SharedCoverCrop { left = 4; top = 5; height = 6 }
            frontCrop = SharedFrontCrop { middleX = 7; middleY = 8; size = 9 }
            copies = listOf(SharedCopy { kind = SharedCopy.Kind.Video(SharedVideoMedium.DVD) })
            reads = listOf(SharedRead { venue = SharedVenue.CINEMA })
        }
        val series = SharedItem {
            id = "i1"
            record = SharedItem.Record.Series(SharedSeries {
                work = shownWork
                seasons = listOf(SharedSeriesSeason { number = 0 }, SharedSeriesSeason { number = 1; name = "First"; episodes = 8; year = 1985 })
            })
            status = SharedStatus { kind = SharedStatus.Kind.BuiltIn(SharedBuiltInStatus.WAITING) }
            seasons = listOf(SharedSeason { season = 1; episodes = 3; opinion = SharedOpinion { ratingQuarters = 16 } })
            reads = listOf(SharedRead { season = 0 })
        }
        val game = SharedItem {
            id = "i1"
            record = SharedItem.Record.Game(SharedGame { work = shownWork })
            status = SharedStatus { kind = SharedStatus.Kind.BuiltIn(SharedBuiltInStatus.ENDLESS) }
            mainCopy = disc
            copies = listOf(SharedCopy { kind = SharedCopy.Kind.Game(own) })
            totalMinutes = 90
            reads = listOf(SharedRead { extent = SharedPlayExtent.EVERYTHING; minutes = 0 })
        }
        val url = "/api/v1/friends/$FRIEND/items/i1/cover"
        fun media(details: RecordDetails) =
            VisitedMedia("Title", 1984, VisitedCover(10, 20, listOf("#112233"), "$url?size=small", "$url?size=medium", url), details)
        val people = listOf("A", "B")
        val expected = listOf(
            VisitedItem(
                "i1", media(RecordDetails.Film(people, 116)), pose = VisitedPose.LYING, standingCrop = CoverCrop(1, 2, 3),
                posterCrop = CoverCrop(4, 5, 6), frontCrop = FrontCrop(7, 8, 9), copies = Copies(holdings = listOf(Holding.Video(VideoMedium.DVD))), reads = listOf(VisitedRead(venue = Venue.CINEMA)),
            ),
            VisitedItem(
                "i1", media(RecordDetails.Series(people, listOf(Season(0), Season(1, "First", 8, 1985)))), status = StatusRef.BuiltIn(BuiltInStatus.WAITING),
                seasons = listOf(VisitedSeason(1, 3, VisitedOpinion(16))), reads = listOf(VisitedRead(season = 0)),
            ),
            VisitedItem(
                "i1", media(RecordDetails.Game(people)), status = StatusRef.BuiltIn(BuiltInStatus.ENDLESS), ownTotalMinutes = 90,
                copies = Copies(
                    GameCopy(GameEdition(GamePlatform.PLAYSTATION_4, GameCase.BLU_RAY_CASE)),
                    listOf(Holding.Game(GameCopy(GameEdition(GamePlatform.OTHER, GameCase.OTHER, OwnPlatform("Vectrex", "VX"))))),
                ),
                reads = listOf(VisitedRead(extent = PlayExtent.EVERYTHING, minutes = 0)),
            ),
        )
        testGateway(visits = FakeVisits(page(film, series, game))) { assertEquals(expected, client.visit(wing = "VIDEO").read<VisitPage>().items) }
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
            SharedBuiltInStatus.NOT_STARTED to BuiltInStatus.NOT_STARTED,
            SharedBuiltInStatus.IN_PROGRESS to BuiltInStatus.IN_PROGRESS,
            SharedBuiltInStatus.FINISHED to BuiltInStatus.FINISHED,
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
            assertEquals(VisitPage(VERSION), client.visit("&version=$VERSION").read())
            assertEquals(ReadFriendLibraryRequest.From.KnownVersion(ByteString(versionBytes)), visits.requests.last().from)
            // An unreadable version is an unknown one.
            for (version in listOf("%20", "wr%C3%B6ng")) {
                assertEquals(HttpStatusCode.OK, client.visit("&version=$version").status)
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
