package io.github.mr3zee.artlibrary.gateway.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.CoverCrop as ApiCrop
import io.github.mr3zee.artlibrary.api.library.CoverCrops as ApiCrops
import io.github.mr3zee.artlibrary.api.library.FrontCrop as ApiFrontCrop
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind as ApiCrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine as ApiCrossedOutLine
import io.github.mr3zee.artlibrary.api.library.Experience as ApiExperience
import io.github.mr3zee.artlibrary.api.library.GameCopy as ApiGameCopy
import io.github.mr3zee.artlibrary.api.library.Holding as ApiHolding
import io.github.mr3zee.artlibrary.api.library.LibraryChange as ApiLibraryChange
import io.github.mr3zee.artlibrary.api.library.Opinion as ApiOpinion
import io.github.mr3zee.artlibrary.api.library.SeasonProgress as ApiSeasonProgress
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.OwnPlatform as ApiOwnPlatform
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.PlayExtent as ApiExtent
import io.github.mr3zee.artlibrary.domain.Venue as ApiVenue
import io.github.mr3zee.artlibrary.domain.VideoMedium as ApiMedium
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.assertErrors
import io.github.mr3zee.artlibrary.gateway.json
import io.github.mr3zee.artlibrary.gateway.read
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.AddExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.AddExperienceResponse
import io.github.mr3zee.artlibrary.library.v1.Copies
import io.github.mr3zee.artlibrary.library.v1.CoverCrop
import io.github.mr3zee.artlibrary.library.v1.CoverCrops
import io.github.mr3zee.artlibrary.library.v1.FrontCrop
import io.github.mr3zee.artlibrary.library.v1.CrossedOutKind
import io.github.mr3zee.artlibrary.library.v1.CrossedOutLine
import io.github.mr3zee.artlibrary.library.v1.Experience
import io.github.mr3zee.artlibrary.library.v1.ExperienceContent
import io.github.mr3zee.artlibrary.library.v1.FaceOut
import io.github.mr3zee.artlibrary.library.v1.GameCopy
import io.github.mr3zee.artlibrary.library.v1.Holding
import io.github.mr3zee.artlibrary.library.v1.Item
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.MoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.MoveItemResponse
import io.github.mr3zee.artlibrary.library.v1.NewStack
import io.github.mr3zee.artlibrary.library.v1.Opinion
import io.github.mr3zee.artlibrary.library.v1.OwnPlatform
import io.github.mr3zee.artlibrary.library.v1.Place
import io.github.mr3zee.artlibrary.library.v1.PlayExtent
import io.github.mr3zee.artlibrary.library.v1.Pose
import io.github.mr3zee.artlibrary.library.v1.SeasonProgress
import io.github.mr3zee.artlibrary.library.v1.SetCoverCropsRequest
import io.github.mr3zee.artlibrary.library.v1.SetCoverCropsResponse
import io.github.mr3zee.artlibrary.library.v1.SetEpisodesSeenRequest
import io.github.mr3zee.artlibrary.library.v1.SetEpisodesSeenResponse
import io.github.mr3zee.artlibrary.library.v1.SetHoldingsRequest
import io.github.mr3zee.artlibrary.library.v1.SetHoldingsResponse
import io.github.mr3zee.artlibrary.library.v1.SetOpinionRequest
import io.github.mr3zee.artlibrary.library.v1.SetOpinionResponse
import io.github.mr3zee.artlibrary.library.v1.SetPrivateNotesRequest
import io.github.mr3zee.artlibrary.library.v1.SetPrivateNotesResponse
import io.github.mr3zee.artlibrary.library.v1.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.library.v1.SetTotalMinutesResponse
import io.github.mr3zee.artlibrary.library.v1.Standing
import io.github.mr3zee.artlibrary.library.v1.Target
import io.github.mr3zee.artlibrary.library.v1.Venue
import io.github.mr3zee.artlibrary.library.v1.VideoMedium
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.client.HttpClient
import io.ktor.client.request.request
import io.ktor.client.statement.HttpResponse
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

/** Records each request. */
private class FakeCards(private val changed: List<Item> = emptyList()) : LibraryService by unused() {
    val requests = mutableListOf<Any>()
    var failure: GrpcStatusCode? = null

    private fun record(request: Any): LibraryChange {
        requests += request
        failure?.let { throw it.asException("text") }
        return LibraryChange {
            wing = Wing.VIDEO
            items = changed
        }
    }

    override suspend fun moveItem(message: MoveItemRequest) = record(message).let { MoveItemResponse { change = it } }
    override suspend fun setOpinion(message: SetOpinionRequest) = record(message).let { SetOpinionResponse { change = it } }
    override suspend fun setPrivateNotes(message: SetPrivateNotesRequest) = record(message).let { SetPrivateNotesResponse { change = it } }
    override suspend fun setEpisodesSeen(message: SetEpisodesSeenRequest) = record(message).let { SetEpisodesSeenResponse { change = it } }
    override suspend fun setTotalMinutes(message: SetTotalMinutesRequest) = record(message).let { SetTotalMinutesResponse { change = it } }
    override suspend fun setHoldings(message: SetHoldingsRequest) = record(message).let { SetHoldingsResponse { change = it } }
    override suspend fun setCoverCrops(message: SetCoverCropsRequest) = record(message).let { SetCoverCropsResponse { change = it } }
    override suspend fun addExperience(message: AddExperienceRequest) = record(message).let {
        AddExperienceResponse {
            experienceId = "new"
            change = it
        }
    }
}

private class CardChange(val request: String, val body: String, val expected: Any, val errors: Map<GrpcStatusCode, Pair<Int, ApiErrorCode>>)

private val usual = mapOf(
    GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.NOT_FOUND),
    GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.ITEM_NOT_IN_LIBRARY),
)
private val changedElsewhere = usual + (GrpcStatusCode.ABORTED to (409 to ApiErrorCode.ITEM_CHANGED))
private val fullCard = usual + (GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.CROSSED_OUT_LIMIT))

private const val PC_COPY = """{"edition":{"platform":"PC","case":"DIGITAL"},"store":"GOG"}"""
private val pcCopy = GameCopy {
    platform = "PC"
    caseFamily = "DIGITAL"
    store = "GOG"
}

/** The routes for the card of a film, a series, and a game. */
class CardRoutesTest {
    private val library = FakeCards()

    private suspend fun HttpClient.send(request: String, body: String): HttpResponse {
        val (method, path) = request.split(' ')
        return request("/api/v1/library/items/i$path") {
            this.method = HttpMethod(method)
            signedIn()
            json(body)
        }
    }

    private val changes = listOf(
        CardChange(
            "PUT /seasons/0/opinion",
            """{"ratingQuarters":17,"review":" So far.\n","shown":{"review":"Old"}}""",
            SetOpinionRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                season = 0
                opinion = Opinion {
                    ratingQuarters = 17
                    review = "So far."
                }
                shown = Opinion { review = "Old" }
            },
            fullCard,
        ),
        CardChange(
            "PUT /seasons/2/private-notes",
            """{"text":" Mine\n","shown":"Old"}""",
            SetPrivateNotesRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                season = 2
                privateNotes = "Mine"
                shown = "Old"
            },
            fullCard,
        ),
        CardChange(
            "POST /seasons/2/reads",
            """{"date":"2020","venue":"CINEMA"}""",
            AddExperienceRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                season = 2
                content = ExperienceContent {
                    date = "2020"
                    venue = Venue.CINEMA
                }
            },
            usual,
        ),
        CardChange(
            "POST /reads",
            """{"extent":"STORY","minutes":90}""",
            AddExperienceRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                content = ExperienceContent {
                    extent = PlayExtent.STORY
                    minutes = 90
                }
            },
            usual,
        ),
        CardChange(
            "POST /seasons/2/opinion/finish",
            """{"content":{"date":"2020","ratingQuarters":30},"shown":{"ratingQuarters":30}}""",
            AddExperienceRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                season = 2
                content = ExperienceContent {
                    date = "2020"
                    ratingQuarters = 30
                }
                endsOpinion = true
                shownOpinion = Opinion { ratingQuarters = 30 }
            },
            fullCard,
        ),
        CardChange(
            "POST /opinion/finish",
            """{"content":{}}""",
            AddExperienceRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                content = ExperienceContent {}
                endsOpinion = true
            },
            fullCard,
        ),
        CardChange(
            "PUT /seasons/1/episodes",
            """{"episodes":5,"shown":4}""",
            SetEpisodesSeenRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                season = 1
                episodes = 5
                shownEpisodes = 4
            },
            changedElsewhere,
        ),
        CardChange(
            "PUT /total-minutes",
            """{"minutes":0,"shown":60}""",
            SetTotalMinutesRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                totalMinutes = 0
                shownTotalMinutes = 60
            },
            changedElsewhere,
        ),
        CardChange(
            "PUT /total-minutes",
            """{"minutes":null}""",
            SetTotalMinutesRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
            },
            changedElsewhere,
        ),
        CardChange(
            "PUT /copies",
            """{"copies":{"edition":$PC_COPY,"holdings":[{"type":"VIDEO","medium":"DVD"}]},"shown":{"holdings":[{"type":"GAME","copy":$PC_COPY}]}}""",
            SetHoldingsRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                copies = Copies {
                    edition = pcCopy
                    holdings = listOf(Holding { kind = Holding.Kind.Video(VideoMedium.DVD) })
                }
                shown = Copies { holdings = listOf(Holding { kind = Holding.Kind.Game(pcCopy) }) }
            },
            changedElsewhere,
        ),
        CardChange(
            "PUT /cover-crops",
            """{"crops":{"coverKey":"c","standing":{"left":1,"top":2,"height":3},"poster":{"left":4,"top":5,"height":6000},"front":{"middleX":7,"middleY":8,"size":9000}}}""",
            SetCoverCropsRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                crops = CoverCrops {
                    coverKey = "c"
                    standing = CoverCrop { left = 1; top = 2; height = 3 }
                    poster = CoverCrop { left = 4; top = 5; height = 6_000 }
                    front = FrontCrop { middleX = 7; middleY = 8; size = 9_000 }
                }
            },
            usual,
        ),
        CardChange("PUT /cover-crops", """{"crops":null}""", SetCoverCropsRequest { accountId = ACCOUNT_ID; itemId = "i" }, usual),
    ) + listOf(
        """{"type":"STANDING"}""" to Pose.Kind.Standing(Standing {}),
        """{"type":"NEW_STACK"}""" to Pose.Kind.NewStack(NewStack {}),
        """{"type":"STACK_OF","itemId":"j"}""" to Pose.Kind.StackOfItemId("j"),
        """{"type":"FACE_OUT"}""" to Pose.Kind.FaceOut(FaceOut {}),
    ).map { (json, protoKind) ->
        CardChange(
            "PUT /place",
            """{"target":{"place":{"type":"SHELF","shelfId":"s"},"index":0,"pose":$json}}""",
            MoveItemRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                target = Target {
                    place = Place { kind = Place.Kind.ShelfId("s") }
                    index = 0
                    pose = Pose { kind = protoKind }
                }
            },
            mapOf(
                GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.ITEM_HAS_READS),
                GrpcStatusCode.ABORTED to (409 to ApiErrorCode.SHELF_CHANGED),
            ),
        )
    }

    @Test
    fun sendsChangesToLibrary() = testGateway(library = library) {
        for (change in changes) {
            library.requests.clear()
            val response = client.send(change.request, change.body)
            val expected = if (change.request.startsWith("POST")) HttpStatusCode.Created else HttpStatusCode.OK
            assertEquals(expected to listOf(change.expected), response.status to library.requests, change.request)
        }
    }

    @Test
    fun reportsErrors() = testGateway(library = library) {
        for (change in changes) assertErrors(change.errors, { library.failure = it }) { client.send(change.request, change.body) }
    }

    @Test
    fun checksValues() = testGateway {
        val twoTimes = """{"type":"GAME","copy":$PC_COPY}"""
        val requests = listOf(
            "PUT /seasons/-1/opinion" to "{}",
            "PUT /seasons/10000/private-notes" to """{"text":null}""",
            "POST /seasons/one/reads" to "{}",
            "POST /reads" to """{"minutes":-1}""",
            "POST /opinion/finish" to "{}",
            "POST /opinion/finish" to """{"content":{"date":"tomorrow"}}""",
            "PUT /seasons/1/episodes" to """{"episodes":1}""",
            "PUT /seasons/1/episodes" to """{"episodes":10001,"shown":0}""",
            "PUT /total-minutes" to "{}",
            "PUT /total-minutes" to """{"minutes":-1}""",
            "PUT /copies" to """{"copies":{}}""",
            "PUT /copies" to """{"copies":{"holdings":[$twoTimes,$twoTimes]},"shown":{}}""",
            "PUT /copies" to """{"copies":{"edition":{"edition":{"platform":"SWITCH","case":"CARD_CASE"},"store":"GOG"}},"shown":{}}""",
            "PUT /cover-crops" to "{}",
            "PUT /cover-crops" to """{"crops":{"coverKey":"c"}}""",
            "PUT /cover-crops" to """{"crops":{"poster":{"left":0,"top":0,"height":1}}}""",
            "PUT /cover-crops" to """{"crops":{"coverKey":"../c","poster":{"left":0,"top":0,"height":1}}}""",
            "PUT /cover-crops" to """{"crops":{"coverKey":"c","poster":{"left":0,"top":1,"height":10000}}}""",
            "PUT /place" to """{"target":{"place":{"type":"CART"},"index":0,"pose":{"type":"FACE_OUT"}}}""",
        )
        for ((request, body) in requests) {
            val response = client.send(request, body)
            assertEquals(HttpStatusCode.BadRequest, response.status, "$request $body")
            response.assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
    }

    @Test
    fun convertsEachFactOfAnItem() {
        val own = GameCopy {
            platform = "OTHER"
            caseFamily = "BIG_BOX"
            ownPlatform = OwnPlatform {
                name = "Amiga"
                code = "AMI"
            }
        }
        val facts = Item {
            id = "i"
            recordId = "f"
            kind = ItemKind.SERIES
            place = Place { kind = Place.Kind.ShelfId("s") }
            stackId = "t"
            faceOut = true
            edition = own
            totalMinutes = 0
            coverCrops = CoverCrops {
                coverKey = "c"; standing = CoverCrop { height = 1 }; lying = CoverCrop { height = 2 }; poster = CoverCrop { height = 3 }
                front = FrontCrop { middleX = 4; middleY = 5; size = 6 }
            }
            holdings = listOf(Holding { kind = Holding.Kind.Video(VideoMedium.VHS) }, Holding { kind = Holding.Kind.Game(pcCopy) })
            seasons = listOf(
                SeasonProgress {
                    season = 0
                    episodes = 3
                    opinion = Opinion { ratingQuarters = 8 }
                    privateNotes = "Mine"
                },
            )
            experiences = listOf(
                Experience {
                    id = "x"
                    season = 0
                    content = ExperienceContent {
                        venue = Venue.HOME
                        extent = PlayExtent.EVERYTHING
                        minutes = 0
                    }
                },
            )
            crossedOut = listOf(
                CrossedOutLine {
                    id = "l"
                    kind = CrossedOutKind.EXPERIENCE
                    season = 4
                    venue = Venue.ELSEWHERE
                    extent = PlayExtent.STORY
                    minutes = 5
                },
            )
        }
        testGateway(library = FakeCards(listOf(facts))) {
            val item = client.send("PUT /total-minutes", """{"minutes":0}""").read<ApiLibraryChange>().items.single()
            assertEquals(ApiGameCopy(GameEdition(GamePlatform.OTHER, GameCase.BIG_BOX, ApiOwnPlatform("Amiga", "AMI"))), item.edition)
            assertEquals(
                listOf(ApiHolding.Video(ApiMedium.VHS), ApiHolding.Game(ApiGameCopy(GameEdition(GamePlatform.PC, GameCase.DIGITAL), GameStore.GOG))),
                item.holdings,
            )
            assertEquals(Triple("t", true, 0), Triple(item.stackId, item.faceOut, item.ownTotalMinutes))
            assertEquals(ApiCrops("c", ApiCrop(0, 0, 1), ApiCrop(0, 0, 2), ApiCrop(0, 0, 3), ApiFrontCrop(4, 5, 6)), item.coverCrops)
            assertEquals(listOf(ApiSeasonProgress(0, 3, ApiOpinion(8), "Mine")), item.seasons)
            assertEquals(listOf(ApiExperience("x", season = 0, venue = ApiVenue.HOME, extent = ApiExtent.EVERYTHING, minutes = 0)), item.reads)
            assertEquals(
                listOf(ApiCrossedOutLine("l", ApiCrossedOutKind.READ, season = 4, venue = ApiVenue.ELSEWHERE, extent = ApiExtent.STORY, minutes = 5)),
                item.crossedOut,
            )
        }
    }
}
