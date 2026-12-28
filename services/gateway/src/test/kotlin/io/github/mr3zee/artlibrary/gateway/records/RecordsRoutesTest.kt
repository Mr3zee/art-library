package io.github.mr3zee.artlibrary.gateway.records

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.GamePart
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualRecordRequest
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualRecordResponse
import io.github.mr3zee.artlibrary.catalog.v1.Film
import io.github.mr3zee.artlibrary.catalog.v1.Game
import io.github.mr3zee.artlibrary.catalog.v1.GetRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetRecordsResponse
import io.github.mr3zee.artlibrary.catalog.v1.ListOwnPlatformsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListOwnPlatformsResponse
import io.github.mr3zee.artlibrary.catalog.v1.Record
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.catalog.v1.SearchRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.SearchRecordsResponse
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualRecordRequest
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualRecordResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.AccountRequestLimits
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.assertErrors
import io.github.mr3zee.artlibrary.gateway.json
import io.github.mr3zee.artlibrary.gateway.recordLimits
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testConfig
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.ktor.client.HttpClient
import io.ktor.client.request.request
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.server.testing.ApplicationTestBuilder
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TestTimeSource

private const val PATH = "/api/v1/records"
private const val FILM = """{"title":" T ","year":1987,"coverKey":"k","details":{"type":"FILM","directors":["D"],"runtimeMinutes":90}}"""
private const val GAME = """{"title":"G","details":{"type":"GAME"}}"""

class RecordsRoutesTest {
    private class FakeRecords : RecordService by unused() {
        val calls = mutableListOf<Any>()
        var failure: GrpcStatusCode? = null
        var found = Record {
            id = "r"
            title = "T"
            manual = true
            details = Record.Details.Film(Film {})
        }

        private fun <T> answer(message: Any, response: T): T {
            calls += message
            failure?.let { throw it.asException("No.") }
            return response
        }

        override suspend fun createManualRecord(message: CreateManualRecordRequest) = answer(message, CreateManualRecordResponse { record = found })
        override suspend fun updateManualRecord(message: UpdateManualRecordRequest) = answer(message, UpdateManualRecordResponse { record = found })
        override suspend fun getRecords(message: GetRecordsRequest) = answer(message, GetRecordsResponse { records = listOf(found) })
        override suspend fun searchRecords(message: SearchRecordsRequest) = answer(message, SearchRecordsResponse { records = listOf(found) })
        override suspend fun listOwnPlatforms(message: ListOwnPlatformsRequest) = answer(message, ListOwnPlatformsResponse {})
    }

    private val records = FakeRecords()

    private fun test(
        limits: AccountRequestLimits = AccountRequestLimits(), accounts: AccountService = FakeSessions(), block: suspend ApplicationTestBuilder.() -> Unit,
    ) = testGateway(records = records, recordRequests = limits, accounts = accounts, test = block)

    private suspend fun HttpClient.send(method: HttpMethod, path: String, body: String? = null): HttpResponse = request("$PATH$path") {
        this.method = method
        signedIn()
        body?.let { json(it) }
    }

    /** One valid request for each route. */
    private val requests = listOf(
        Triple(HttpMethod.Get, "/search?kind=FILM&query=a", null),
        Triple(HttpMethod.Get, "/platforms", null),
        Triple(HttpMethod.Get, "/r", null),
        Triple(HttpMethod.Post, "/manual", FILM),
        Triple(HttpMethod.Put, "/manual/r", FILM),
    )

    @Test
    fun sendsAccountOfTheSession() = test {
        assertEquals(HttpStatusCode.Created, client.send(HttpMethod.Post, "/manual", FILM).status)
        val created = records.calls.single() as CreateManualRecordRequest
        assertEquals(listOf(ACCOUNT_ID, "T", 1987, "k"), created.record.let { listOf(created.accountId, it.title, it.year, it.coverKey) })
        client.send(HttpMethod.Put, "/manual/r", GAME)
        val updated = records.calls.last() as UpdateManualRecordRequest
        assertEquals(ACCOUNT_ID to "r", updated.accountId to updated.recordId)
        assertFalse(updated.record.presence.hasYear || updated.record.presence.hasCoverKey)
        client.send(HttpMethod.Get, "/search?kind=GAME&query=%20a%20&year=1990&limit=7")
        val search = records.calls.last() as SearchRecordsRequest
        assertEquals(listOf(ACCOUNT_ID, "a", 1990, 7), listOf(search.accountId, search.query, search.year, search.limit))
        client.send(HttpMethod.Get, "/platforms")
        assertEquals(ACCOUNT_ID, (records.calls.last() as ListOwnPlatformsRequest).accountId)
    }

    /** The answer must not tell who made the record. */
    @Test
    fun answerHasNoAccount() = test {
        for ((method, path, body) in requests) {
            val text = client.send(method, path, body).bodyAsText()
            assertFalse("account" in text.lowercase() || ACCOUNT_ID in text, text)
        }
    }

    @Test
    fun wrongRequestCallsNoService() = test {
        for (body in listOf(
            "{}", """{"title":"T"}""", """{"title":"","details":{"type":"FILM"}}""", """{"title":"T","details":{"type":"BOOK"}}""",
            """{"title":"T","details":{"type":"GAME","editions":[{"platform":"AMIGA","case":"OTHER"}]}}""",
        )) client.send(HttpMethod.Post, "/manual", body).assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        for (query in listOf("query=a", "kind=BOOK&query=a", "kind=film&query=a", "kind=FILM", "kind=FILM&query=a&year=x", "kind=FILM&query=a&limit=0")) {
            client.send(HttpMethod.Get, "/search?$query").assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
        val large = """{"title":"${"a".repeat(512 * 1024)}","details":{"type":"FILM"}}"""
        for ((method, path) in listOf(HttpMethod.Post to "/manual", HttpMethod.Put to "/manual/r")) {
            client.send(method, path, large).assertError(HttpStatusCode.PayloadTooLarge, ApiErrorCode.PAYLOAD_TOO_LARGE)
        }
        assertEquals(emptyList(), records.calls)
    }

    @Test
    fun mapsErrors() = test {
        assertErrors(
            mapOf(
                GrpcStatusCode.ALREADY_EXISTS to (409 to ApiErrorCode.PLATFORM_CODE_USED),
                GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.COVER_NOT_FOUND),
                GrpcStatusCode.PERMISSION_DENIED to (403 to ApiErrorCode.FORBIDDEN),
                GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.NOT_FOUND),
                GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.TOO_MANY_REQUESTS),
            ),
            { records.failure = it },
        ) { client.send(HttpMethod.Put, "/manual/r", FILM) }
    }

    @Test
    fun everyRequestCountsForTheLimit() {
        for ((method, path, body) in requests) {
            val time = TestTimeSource()
            test(AccountRequestLimits(burst = 2, perSecond = 1, time = time)) {
                repeat(2) { assertTrue(client.send(method, path, body).status.value < 300) }
                client.send(method, path, body).assertError(HttpStatusCode.TooManyRequests, ApiErrorCode.TOO_MANY_REQUESTS)
                time += 1.seconds
                assertTrue(client.send(method, path, body).status.value < 300)
            }
        }
    }

    @Test
    fun limitIsForOneAccount() {
        val time = TestTimeSource()
        val limits = AccountRequestLimits(burst = 1, perSecond = 1, maxAccounts = 2, time = time)
        fun isAllowed(account: String) = runCatching { limits.acquire(account) }.isSuccess
        assertEquals(listOf(true, false, true, false), listOf("a", "a", "b", "b").map(::isAllowed))
        time += 1.seconds
        assertEquals(listOf(true, false), listOf("a", "a").map(::isAllowed))
    }

    @Test
    fun ownerOfTheInstanceSetsTheRateOfTheEntriesByHand() {
        for (rate in listOf(2, 5)) {
            val time = TestTimeSource()
            val limits = recordLimits(testConfig.copy(recordRequestsPerSecond = rate), time)
            fun allowed() = generateSequence { runCatching { limits.acquire("a") }.isSuccess }.takeWhile { it }.count()
            assertEquals(60, allowed())
            time += 1.seconds
            assertEquals(rate, allowed())
        }
    }

    @Test
    fun closedWingDoesNotExist() = test(accounts = FakeSessions(listOf(Wing.BOOKS))) {
        for ((method, path, body) in requests) client.send(method, path, body).assertError(HttpStatusCode.NotFound, ApiErrorCode.NOT_FOUND)
        client.send(HttpMethod.Post, "/manual", GAME).assertError(HttpStatusCode.NotFound, ApiErrorCode.NOT_FOUND)
        // The gateway learns the kind only from the record.
        assertEquals(listOf("GetRecordsRequest"), records.calls.map { it::class.simpleName.orEmpty().removeSuffix("Internal") })
    }

    /** The largest record by hand, with letters of 3 bytes. */
    @Test
    fun largestRecordFitsIntoTheLimit() = test {
        fun text(length: Int) = "字".repeat(length)
        val game = RecordDetails.Game(
            developers = List(50) { text(200) },
            publishers = List(50) { text(200) },
            editions = List(50) { GameEdition(GamePlatform.OTHER, GameCase.OTHER, OwnPlatform(text(60), "${10 + it}")) },
            parts = List(100) { GamePart(text(500), GamePartKind.EXPANSION) },
        )
        records.found = Record {
            id = "r"
            title = "G"
            details = Record.Details.Game(Game {})
        }
        val body = Json.encodeToString(ManualRecordRequest(text(500), text(500), "ja", 2000, "k", game))
        assertEquals(HttpStatusCode.Created, client.send(HttpMethod.Post, "/manual", body).status, "${body.encodeToByteArray().size} bytes")
    }
}
