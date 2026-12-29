package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.auth.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.api.auth.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.VisitResponse
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.Wings
import io.github.mr3zee.artlibrary.client.friends.HttpFriendsApi
import io.github.mr3zee.artlibrary.client.friends.HttpVisitApi
import io.github.mr3zee.artlibrary.client.library.TaggedLibrary
import io.github.mr3zee.artlibrary.domain.Wing
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.toByteArray
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.ByteArrayContent
import io.ktor.http.headersOf
import io.ktor.utils.io.ByteChannel
import io.ktor.utils.io.close
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.io.IOException

class GatewayHttpTest {
    private val jsonHeaders = headersOf(HttpHeaders.ContentType, "application/json")

    private fun engine(status: HttpStatusCode, contentType: String, body: String) =
        MockEngine { respond(body, status, headersOf(HttpHeaders.ContentType, contentType)) }

    private suspend fun lookupFailure(engine: MockEngine): GatewayException =
        assertFailsWith<GatewayException> { GatewayClient("http://gateway", engine).books.lookup("9780306406157") }

    @Test
    fun readsEditionOfNewerGateway() = runTest {
        val engine = engine(
            HttpStatusCode.OK,
            "application/json",
            """{"edition":{"id":"1","title":"T","authors":["A","B"],"source":"NEW_SOURCE","sourceKey":"K","pages":96}}""",
        )

        assertEquals(
            BookEdition(id = "1", title = "T", authors = listOf("A", "B"), source = BookSource.UNKNOWN, sourceKey = "K"),
            GatewayClient("http://gateway", engine).books.lookup("0-14-032872-6"),
        )
        assertEquals(
            "http://gateway/api/v1/books/lookup?isbn=0-14-032872-6",
            engine.requestHistory.single().url.toString(),
        )
    }

    @Test
    fun readsLibraryOfOlderAndNewerGateway() = runTest {
        val library = Library(Wing.BOOKS, emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), revision = 3)
        val fields = """"wing":"BOOKS","shelves":[],"cart":[],"items":[],"customStatuses":[],"editions":[],"revision":3"""
        val answers = mapOf(
            "{$fields}" to library,
            """{$fields,"accountId":"a"}""" to library.copy(accountId = "a"),
            """{$fields,"accountId":"a","newField":{"b":1}}""" to library.copy(accountId = "a"),
        )
        for ((json, expected) in answers) {
            val engine = engine(HttpStatusCode.OK, "application/json", json)
            assertEquals(expected, GatewayClient("http://gateway", engine).library.getLibrary())
        }
    }

    @Test
    fun readsApiError() = runTest {
        val exception = lookupFailure(
            engine(
                HttpStatusCode.NotFound,
                "application/json",
                """{"code":"EDITION_NOT_FOUND","message":"No edition."}""",
            ),
        )
        assertEquals(404, exception.status)
        assertEquals(ApiErrorCode.EDITION_NOT_FOUND, exception.error?.code)
        assertEquals("No edition.", exception.message)
    }

    @Test
    fun acceptsUnknownErrorCode() = runTest {
        val exception = lookupFailure(
            engine(HttpStatusCode.Gone, "application/json", """{"code":"FROM_THE_FUTURE","message":"Gone."}"""),
        )
        assertEquals(ApiErrorCode.UNKNOWN, exception.error?.code)
        assertEquals("Gone.", exception.message)
    }

    @Test
    fun reportsStatusWhenErrorIsNotJson() = runTest {
        val exception = lookupFailure(engine(HttpStatusCode.BadGateway, "text/html", "<html>"))
        assertEquals(502, exception.status)
        assertNull(exception.error)
    }

    @Test
    fun reportsUnreadableSuccess() = runTest {
        assertEquals(200, lookupFailure(engine(HttpStatusCode.OK, "text/html", "<html>")).status)
    }

    @Test
    fun wrapsNetworkFailure() = runTest {
        // The JavaScript engine throws an Error, not an Exception.
        val exception = lookupFailure(MockEngine { throw Error("Fail to fetch") })
        assertNull(exception.status)
        assertEquals("The client got no answer.", exception.message)
    }

    @Test
    fun limitsTime() = runTest {
        val http = GatewayHttp("http://gateway", MockEngine { awaitCancellation() }, timeout = 20.milliseconds)
        assertNull(assertFailsWith<GatewayException> { http.get<BookEdition>("books/lookup") }.status)
    }

    @Test
    fun givesUploadMoreTime() = runTest {
        val engine = MockEngine { request ->
            if (request.body.contentLength != 1L) awaitCancellation()
            delay(100.milliseconds)
            respond("", HttpStatusCode.NoContent)
        }
        val http = GatewayHttp("http://gateway", engine, timeout = 20.milliseconds, uploadTimeout = 60.seconds)
        http.upload<Unit>("covers", ByteArrayContent(byteArrayOf(1)))
        assertFailsWith<GatewayException> { http.post<Unit>("covers") }
    }

    @Test
    fun givesTheCopyOfACoverMoreTime() = runTest {
        val engine = MockEngine {
            delay(100.milliseconds)
            respond("", HttpStatusCode.NoContent)
        }
        val http = GatewayHttp("http://gateway", engine, timeout = 20.milliseconds, uploadTimeout = 60.seconds)
        http.copyCover<Unit>("copy")
        assertFailsWith<GatewayException> { http.post<Unit>("copy") }
    }

    @Test
    fun givesVisitMoreTime() = runTest {
        val engine = MockEngine {
            delay(100.milliseconds)
            respond("""{"version":"v"}""", HttpStatusCode.OK, jsonHeaders)
        }
        val http = GatewayHttp("http://gateway", engine, timeout = 20.milliseconds, visitTimeout = 60.seconds)
        assertEquals(VisitResponse("v"), HttpVisitApi(http).visit("f"))
        assertFailsWith<GatewayException> { HttpFriendsApi(http).getFriends() }
    }

    @Test
    fun knowsWhenResultIsUnknown() = runTest {
        val results = listOf(200, 302, 400, 404, 409, 499, 500, 503).associateWith { status ->
            lookupFailure(engine(HttpStatusCode.fromValue(status), "text/html", "<html>")).isResultUnknown
        }
        assertEquals(listOf(400, 404, 409, 499), results.filterValues { !it }.keys.toList())
        assertEquals(true, lookupFailure(MockEngine { throw Error("Fail to fetch") }).isResultUnknown)
    }

    @Test
    fun hasNoStatusWhenConnectionBreaksInBody() = runTest {
        val engine = MockEngine {
            val body = ByteChannel().apply { close(IOException("reset")) }
            respond(body, HttpStatusCode.OK, jsonHeaders)
        }
        // The result of a change is unknown for the caller, as without a response.
        assertNull(lookupFailure(engine).status)
    }

    @Test
    fun passesCancellationOfCaller() = runTest {
        val http = GatewayHttp("http://gateway", MockEngine { awaitCancellation() })
        assertNull(withTimeoutOrNull(10.milliseconds) { http.get<BookEdition>("books/lookup") })
    }

    @Test
    fun encodesIds() = runTest {
        val engine = engine(HttpStatusCode.OK, "application/json", """{"wing":"BOOKS","revision":1}""")
        GatewayClient("http://gateway", engine).library.run {
            renameShelf("a/b?c", "d&e")
            deleteOldShelf("a/b", emptyList())
            deleteCutStatus("s?", emptyList())
        }
        assertEquals(
            listOf(
                "http://gateway/api/v1/library/shelves/a%2Fb%3Fc/name",
                "http://gateway/api/v1/library/old-shelves/a%2Fb/discard",
                "http://gateway/api/v1/library/cut-statuses/s%3F/discard",
            ),
            engine.requestHistory.map { it.url.toString() },
        )
    }

    @Test
    fun asksForTheLibraryOnlyWhenItChanged() = runTest {
        val body = """{"wing":"BOOKS","shelves":[],"cart":[],"items":[],"customStatuses":[],"editions":[],"revision":7}"""
        var tag: String? = "W/\"a\""
        val engine = MockEngine { request ->
            if (tag != null && request.headers[HttpHeaders.IfNoneMatch] == tag) respond("", HttpStatusCode.NotModified)
            else respond(body, HttpStatusCode.OK, headersOf(*listOfNotNull(
                HttpHeaders.ContentType to listOf("application/json"),
                tag?.let { HttpHeaders.ETag to listOf(it) },
            ).toTypedArray()))
        }
        val library = GatewayClient("http://gateway", engine).library
        val first = library.loadLibrary(null)!!
        assertEquals(7L to "W/\"a\"", first.library.revision to first.tag)
        assertNull(engine.requestHistory.single().headers[HttpHeaders.IfNoneMatch])
        assertNull(library.loadLibrary(first.tag))
        // A proxy can remove the tag.
        tag = null
        assertEquals(TaggedLibrary(first.library, null), library.loadLibrary(first.tag))
    }

    /** The calls with an ID have no wing. The server knows the wing of each thing. */
    @Test
    fun sendsTheWingOnlyWithoutAnId() = runTest {
        val change = """{"wing":"VIDEO","revision":1}"""
        val engine = MockEngine { request ->
            val body = when (request.url.encodedPath.substringAfterLast('/')) {
                "library" -> """{"wing":"VIDEO","shelves":[],"cart":[],"items":[],"customStatuses":[],"editions":[],"revision":7}"""
                "items" -> """{"itemId":"i","change":$change}"""
                "shelves" -> """{"shelfId":"s","change":$change}"""
                "statuses" -> """{"statusId":"c","change":$change}"""
                "wings", "GAMES" -> """{"opened":["VIDEO"],"openable":["BOOKS"]}"""
                else -> change
            }
            respond(body, HttpStatusCode.OK, jsonHeaders)
        }
        val gateway = GatewayClient("http://gateway", engine)
        gateway.library(Wing.VIDEO).run {
            getLibrary()
            addItem("r", ItemTarget(ItemPlace.Cart, 0))
            createShelf("S", 0)
            createCustomStatus(CustomStatusRequest("A", "#aabbcc"))
            removeItem("i")
        }
        assertEquals(Wings(listOf(Wing.VIDEO), listOf(Wing.BOOKS)), gateway.wings.getWings())
        gateway.wings.openWing(Wing.GAMES)
        gateway.wings.reorderWings(listOf(Wing.VIDEO, Wing.BOOKS))
        assertEquals(
            listOf(
                "GET library?wing=VIDEO", "POST library/items?wing=VIDEO", "POST library/shelves?wing=VIDEO", "POST library/statuses?wing=VIDEO",
                "DELETE library/items/i", "GET library/wings", "PUT library/wings/GAMES", "PUT library/wings",
            ),
            engine.requestHistory.map { "${it.method.value} ${it.url.toString().removePrefix("http://gateway/api/v1/")}" },
        )
        assertEquals("""{"wings":["VIDEO","BOOKS"]}""", engine.requestHistory.last().body.toByteArray().decodeToString())
    }

    /** Without a tag in the request, the client has no library to keep. */
    @Test
    fun rejectsNotModifiedWithoutATag() = runTest {
        val engine = MockEngine { respond("", HttpStatusCode.NotModified) }
        assertEquals(304, assertFailsWith<GatewayException> { GatewayClient("http://gateway", engine).library.getLibrary() }.status)
    }

    @Test
    fun sendsJsonBody() = runTest {
        val engine = engine(HttpStatusCode.OK, "application/json", """{"wing":"BOOKS","revision":1}""")
        GatewayClient("http://gateway", engine).library.setFormat("i", null)

        val request = engine.requestHistory.single()
        assertEquals(HttpMethod.Put, request.method)
        assertEquals(ContentType.Application.Json, request.body.contentType?.withoutParameters())
        assertEquals("""{"format":null}""", request.body.toByteArray().decodeToString())
    }

    @Test
    fun knowsWhenResultOfFriendsAndSharingIsUnknown() = runTest {
        val calls = mapOf<String, suspend (GatewayClient) -> Any>(
            "sendRequest" to { it.friends.sendRequest("kim") },
            "cancelRequest" to { it.friends.cancelRequest("i") },
            "acceptLetter" to { it.friends.acceptLetter("i") },
            "declineLetter" to { it.friends.declineLetter("i") },
            "removeFriend" to { it.friends.removeFriend("i") },
            "confirmNewLock" to { it.friends.confirmNewLock("i", "k") },
            "createInvite" to { it.friends.createInvite() },
            "addBlock" to { it.friends.addBlock(BlockTarget.Domain("b.example")) },
            "removeBlock" to { it.friends.removeBlock("i") },
            "setSwitches" to { it.sharing.setSwitches(SharingSwitches.DEFAULT) },
            "setWingShared" to { it.sharing.setWingShared(Wing.GAMES, false) },
            "setHidden" to { it.sharing.setHidden("i", true) },
        )
        suspend fun failure(engine: MockEngine, call: suspend (GatewayClient) -> Any) =
            assertFailsWith<GatewayException> { call(GatewayClient("http://gateway", engine)) }
                .also { assertEquals(1, engine.requestHistory.size, "The client never sends a change again.") }

        for ((name, call) in calls) {
            for ((status, code) in listOf(400 to "INVALID_ADDRESS", 409 to "LOCK_CHANGED", 429 to "TOO_MANY_REQUESTS")) {
                val exception = failure(
                    engine(HttpStatusCode.fromValue(status), "application/json", """{"code":"$code","message":"m"}"""), call,
                )
                assertEquals(false to code, exception.isResultUnknown to exception.error?.code?.name, name)
            }
            for (status in listOf(503, 504)) {
                val error = """{"code":"SERVICE_UNAVAILABLE","message":"m"}"""
                assertEquals(true, failure(engine(HttpStatusCode.fromValue(status), "application/json", error), call).isResultUnknown, name)
            }
            // The change is stored, and the client can't read the new state.
            assertEquals(true, failure(engine(HttpStatusCode.OK, "application/json", "{}"), call).isResultUnknown, name)
            val brokenBody = MockEngine { respond(ByteChannel().apply { close(IOException("reset")) }, HttpStatusCode.OK, jsonHeaders) }
            assertEquals(true, failure(brokenBody, call).isResultUnknown, name)
        }
    }

    /** The routes of "Friends and visits" in `docs/architecture.md`. */
    @Test
    fun sendsRequestsForFriendsAndVisits() = runTest {
        val engine = MockEngine { request ->
            val body = when {
                request.url.encodedPath.endsWith("/invites") -> """{"id":"i","link":"l","expiresAt":"2026-12-22T10:00:00Z"}"""
                request.url.encodedPath.endsWith("/library") -> """{"version":"v"}"""
                request.url.encodedPath.endsWith("/copy") ->
                    """{"key":"k","coverUrl":"u","width":1,"height":1,"dominantColors":["#112233"]}"""

                request.url.encodedPath.endsWith("/hidden") -> """{"wing":"BOOKS","revision":1}"""
                "/library/sharing" in request.url.encodedPath || request.url.encodedPath.endsWith("/letter") ->
                    """{"switches":{"showRatings":true,"showDates":true,"showReviews":true,"showWishlist":true,"showProgress":true},"reviewed":true,"wings":[],"reviewCount":0}"""

                else -> """{"ownAddress":"ann","otherInstancesAllowed":false}"""
            }
            respond(body, HttpStatusCode.OK, jsonHeaders)
        }
        val gateway = GatewayClient("http://gateway", engine)
        gateway.friends.run {
            getFriends()
            sendRequest("kim")
            sendRequest("kim", InviteTicket("c", "k"))
            cancelRequest("a/b")
            acceptLetter("a/b")
            acceptLetter("l", "k")
            declineLetter("a/b")
            removeFriend("a/b")
            confirmNewLock("a/b", "k")
            createInvite()
            revokeInvite("a/b")
            addBlock(BlockTarget.Address("kim"))
            addBlock(BlockTarget.Domain("b.example"))
            removeBlock("a/b")
        }
        gateway.visits.visit("a/b")
        gateway.visits.visit("f", "v+/=")
        gateway.visits.nextPage("a/b", Wing.VIDEO, "p+/=")
        gateway.visits.copyCover("a/b", "c/d")
        gateway.sharing.getSharing()
        gateway.sharing.setSwitches(SharingSwitches.DEFAULT)
        gateway.sharing.setWingShared(Wing.GAMES, false)
        gateway.sharing.setHidden("a/b", true)
        gateway.sharing.removeFriendsLetter()

        val start = "http://gateway/api/v1/"
        assertEquals(
            listOf(
                "GET friends ", """POST friends/requests {"address":"kim"}""",
                """POST friends/requests {"address":"kim","invite":{"code":"c","keyId":"k"}}""", "DELETE friends/requests/a%2Fb ",
                "POST friends/letters/a%2Fb/accept {}", """POST friends/letters/l/accept {"confirmedKeyId":"k"}""",
                "POST friends/letters/a%2Fb/decline ", "DELETE friends/a%2Fb ",
                """PUT friends/a%2Fb/lock {"confirmedKeyId":"k"}""", "POST friends/invites ", "DELETE friends/invites/a%2Fb ",
                """POST friends/blocks {"target":{"type":"ADDRESS","address":"kim"}}""",
                """POST friends/blocks {"target":{"type":"DOMAIN","domain":"b.example"}}""", "DELETE friends/blocks/a%2Fb ",
                "GET friends/a%2Fb/library?wing=BOOKS ", "GET friends/f/library?wing=BOOKS&version=v%2B%2F%3D ",
                "GET friends/a%2Fb/library?wing=VIDEO&page=p%2B%2F%3D ", "POST friends/a%2Fb/items/c%2Fd/cover/copy ",
                "GET library/sharing ",
                """PUT library/sharing {"showRatings":true,"showDates":true,"showReviews":true,"showWishlist":true,"showProgress":true}""",
                """PUT library/sharing/wings/GAMES {"shared":false}""",
                """PUT library/items/a%2Fb/hidden {"hidden":true}""", "DELETE library/sharing/letter ",
            ),
            engine.requestHistory.map {
                "${it.method.value} ${it.url.toString().removePrefix(start)} ${it.body.toByteArray().decodeToString()}"
            },
        )
    }

    /** The routes of "Accounts of the instance" in `docs/architecture.md`. */
    @Test
    fun sendsRequestsForAccounts() = runTest {
        val engine = MockEngine { request ->
            val path = request.url.encodedPath
            val body = when {
                path.endsWith("/password-letter") -> """{"id":"a","userName":"ann","displayName":"Ann"}"""
                path.endsWith("/password-link") && request.method == HttpMethod.Post && "admin" in path ->
                    """{"link":"l","expiresAt":"2026-12-24T10:00:00Z"}"""

                path.endsWith("/opened-letters") -> """{"ids":["b"]}"""
                "admin/invites" in path -> """{"invites":[]}"""
                else -> """{"accounts":[],"listedAt":"1970-01-01T00:00:00Z"}"""
            }
            if (path.endsWith("auth/password-link")) respond("", HttpStatusCode.NoContent) else respond(body, HttpStatusCode.OK, jsonHeaders)
        }
        val gateway = GatewayClient("http://gateway", engine)
        gateway.accounts.run {
            getAccounts()
            markSeen(Instant.fromEpochSeconds(0))
            setState("a/b", AccountState.OFF)
            delete("a/b")
            createPasswordLink("a/b")
            cancelPasswordLink("a/b")
            getInvites()
            cancelInvite("a/b")
        }
        gateway.auth.usePasswordLink(UsePasswordLinkRequest("c", "p"))
        gateway.auth.removePasswordLetter()
        assertEquals(listOf("b"), gateway.auth.openedLetters().ids)
        gateway.auth.changeOpenedLetters(ChangeOpenedLettersRequest(listOf("b"), listOf("a")))
        assertEquals(
            listOf(
                "GET admin/accounts ", """PUT admin/accounts/seen {"seenAt":"1970-01-01T00:00:00Z"}""", """PUT admin/accounts/a%2Fb/state {"state":"OFF"}""", "DELETE admin/accounts/a%2Fb ",
                "POST admin/accounts/a%2Fb/password-link ", "DELETE admin/accounts/a%2Fb/password-link ",
                "GET admin/invites ", "DELETE admin/invites/a%2Fb ",
                """POST auth/password-link {"code":"c","newPassword":"p"}""", "DELETE auth/password-letter ",
                "GET auth/opened-letters ", """POST auth/opened-letters {"opened":["b"],"gone":["a"]}""",
            ),
            engine.requestHistory.map {
                "${it.method.value} ${it.url.toString().removePrefix("http://gateway/api/v1/")} ${it.body.toByteArray().decodeToString()}"
            },
        )
    }

    @Test
    fun acceptsEmptyResponse() = runTest {
        val engine = MockEngine { respond("", HttpStatusCode.NoContent) }
        GatewayClient("http://gateway", engine).auth.logout()
        assertEquals("http://gateway/api/v1/auth/logout", engine.requestHistory.single().url.toString())
    }

    @Test
    fun sendsFileWithoutTypeAsUnknownBytes() = runTest {
        val engine = engine(HttpStatusCode.UnsupportedMediaType, "text/plain", "")
        val books = GatewayClient("http://gateway", engine).books
        assertFailsWith<GatewayException> { books.uploadCover(byteArrayOf(1), contentType = "") }
        assertEquals(ContentType.Application.OctetStream, engine.requestHistory.single().body.contentType)
    }
}
