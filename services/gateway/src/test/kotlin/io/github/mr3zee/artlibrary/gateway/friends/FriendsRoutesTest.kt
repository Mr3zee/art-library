package io.github.mr3zee.artlibrary.gateway.friends

import com.google.protobuf.kotlin.Timestamp
import com.google.protobuf.kotlin.invoke
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.FriendInvite
import io.github.mr3zee.artlibrary.friends.v1.AcceptLetterRequest
import io.github.mr3zee.artlibrary.friends.v1.AcceptLetterResponse
import io.github.mr3zee.artlibrary.friends.v1.AddBlockRequest
import io.github.mr3zee.artlibrary.friends.v1.AddBlockResponse
import io.github.mr3zee.artlibrary.friends.v1.Address
import io.github.mr3zee.artlibrary.friends.v1.Block
import io.github.mr3zee.artlibrary.friends.v1.BlockTarget
import io.github.mr3zee.artlibrary.friends.v1.CancelRequestRequest
import io.github.mr3zee.artlibrary.friends.v1.CancelRequestResponse
import io.github.mr3zee.artlibrary.friends.v1.ConfirmNewLockRequest
import io.github.mr3zee.artlibrary.friends.v1.ConfirmNewLockResponse
import io.github.mr3zee.artlibrary.friends.v1.CreateInviteRequest
import io.github.mr3zee.artlibrary.friends.v1.CreateInviteResponse
import io.github.mr3zee.artlibrary.friends.v1.DeclineLetterRequest
import io.github.mr3zee.artlibrary.friends.v1.DeclineLetterResponse
import io.github.mr3zee.artlibrary.friends.v1.Friend
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition
import io.github.mr3zee.artlibrary.friends.v1.Friends
import io.github.mr3zee.artlibrary.friends.v1.FriendsService
import io.github.mr3zee.artlibrary.friends.v1.GetFriendsRequest
import io.github.mr3zee.artlibrary.friends.v1.GetFriendsResponse
import io.github.mr3zee.artlibrary.friends.v1.Invite
import io.github.mr3zee.artlibrary.friends.v1.InviteState
import io.github.mr3zee.artlibrary.friends.v1.InviteTicket
import io.github.mr3zee.artlibrary.friends.v1.Letter
import io.github.mr3zee.artlibrary.friends.v1.LetterKind
import io.github.mr3zee.artlibrary.friends.v1.NewLock
import io.github.mr3zee.artlibrary.friends.v1.RemoveBlockRequest
import io.github.mr3zee.artlibrary.friends.v1.RemoveBlockResponse
import io.github.mr3zee.artlibrary.friends.v1.RemoveFriendRequest
import io.github.mr3zee.artlibrary.friends.v1.RemoveFriendResponse
import io.github.mr3zee.artlibrary.friends.v1.RevokeInviteRequest
import io.github.mr3zee.artlibrary.friends.v1.RevokeInviteResponse
import io.github.mr3zee.artlibrary.friends.v1.SendRequestRequest
import io.github.mr3zee.artlibrary.friends.v1.SendRequestResponse
import io.github.mr3zee.artlibrary.friends.v1.SentRequest
import io.github.mr3zee.artlibrary.friends.v1.SentRequestState
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.assertErrors
import io.github.mr3zee.artlibrary.gateway.json
import io.github.mr3zee.artlibrary.gateway.read
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testConfig
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.ktor.client.HttpClient
import io.ktor.client.request.request
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Instant
import io.github.mr3zee.artlibrary.api.friends.Friends as ApiFriends

private const val CODE = "abcdefghijklmnopqrstuvwxyz"
private const val KEY = "zyxwvutsrqponmlkjihgfedcba"

private fun kim(host: String? = "b.example") = Address {
    userName = "kim"
    host?.let { domain = it }
}

private fun time(second: Long) = Timestamp { seconds = second }

private val lock = NewLock {
    knownKeyId = KEY
    offeredKeyId = CODE
    changedAt = time(2)
}

private val conditions = listOf(
    FriendCondition.NEW_LOCK, FriendCondition.PAUSED, FriendCondition.WAITING, FriendCondition.NOT_AVAILABLE, FriendCondition.OPEN,
)
private val letterKinds = listOf(LetterKind.FRIEND_REQUEST, LetterKind.ASKS_AGAIN, LetterKind.INVITE_USED)

/** Has each part that the contract knows. */
private val everything = Friends {
    ownAddress = Address { userName = "ann" }
    otherInstancesAllowed = true
    friends = conditions.map { state ->
        Friend {
            id = "f-$state"
            address = kim()
            displayName = "Kim"
            condition = state
            if (state == FriendCondition.NEW_LOCK) newLock = lock
        }
    }
    sentRequests = listOf(null, lock).map { value ->
        SentRequest {
            id = "s"
            address = kim(host = null)
            sentAt = time(0)
            expiresAt = time(60)
            state = if (value == null) SentRequestState.INVITE_NOT_VALID else SentRequestState.SENT
            value?.let { newLock = it }
            if (value == null) endedAt = time(3)
        }
    }
    letters = letterKinds.map { type ->
        Letter {
            id = "l"
            kind = type
            address = kim()
            displayName = "Kim"
            receivedAt = time(1)
            if (type == LetterKind.ASKS_AGAIN) newLock = lock
        }
    }
    blocks = listOf(BlockTarget.Kind.Address(kim()), BlockTarget.Kind.Domain("c.example")).map { value ->
        Block {
            id = "b"
            target = BlockTarget { kind = value }
        }
    }
    invites = listOf(InviteState.OPEN, InviteState.USED).map { value ->
        Invite {
            id = "i"
            createdAt = time(0)
            expiresAt = time(60)
            if (value == InviteState.OPEN) hint = "wxyz"
            state = value
        }
    }
}

private val apiLock = """{"knownKeyId":"$KEY","offeredKeyId":"$CODE","changedAt":"1970-01-01T00:00:02Z"}"""

private val everythingAsJson = """{"ownAddress":"ann","otherInstancesAllowed":true,"friends":[""" +
    conditions.joinToString(",") {
        val lock = if (it == FriendCondition.NEW_LOCK) apiLock else "null"
        """{"id":"f-$it","address":"kim@b.example","displayName":"Kim","condition":"$it","newLock":$lock}"""
    } + """],"sentRequests":[""" +
    listOf("null" to "INVITE_NOT_VALID", apiLock to "SENT").joinToString(",") { (lock, state) ->
        val endedAt = if (lock == "null") "\"1970-01-01T00:00:03Z\"" else "null"
        """{"id":"s","address":"kim","sentAt":"1970-01-01T00:00:00Z","expiresAt":"1970-01-01T00:01:00Z","newLock":$lock,"state":"$state","endedAt":$endedAt}"""
    } + """],"letters":[""" +
    letterKinds.joinToString(",") {
        val lock = if (it == LetterKind.ASKS_AGAIN) apiLock else "null"
        """{"id":"l","kind":"$it","address":"kim@b.example","displayName":"Kim","receivedAt":"1970-01-01T00:00:01Z","newLock":$lock}"""
    } + """],"blocks":[{"id":"b","target":{"type":"ADDRESS","address":"kim@b.example"}},""" +
    """{"id":"b","target":{"type":"DOMAIN","domain":"c.example"}}],"invites":[""" +
    listOf("\"wxyz\"" to "OPEN", "null" to "USED").joinToString(",") { (hint, state) ->
        """{"id":"i","createdAt":"1970-01-01T00:00:00Z","expiresAt":"1970-01-01T00:01:00Z","hint":$hint,"state":"$state"}"""
    } + "]}"

/** Writes each call as a text. */
internal class FakeFriends : FriendsService {
    val calls = mutableListOf<String>()
    var failure: GrpcStatusCode? = null

    private fun answer(accountId: String, call: String): Friends {
        assertEquals(ACCOUNT_ID, accountId)
        calls += call
        failure?.let { throw it.asException("text") }
        return everything
    }

    private fun text(address: Address) =
        address.userName + if (address.presence.hasDomain) "@${address.domain}" else ""

    override suspend fun getFriends(message: GetFriendsRequest) =
        answer(message.accountId, "get").let { GetFriendsResponse { friends = it } }

    override suspend fun sendRequest(message: SendRequestRequest): SendRequestResponse {
        val invite = if (!message.presence.hasInvite) "" else message.invite.run {
            " with $code" + if (presence.hasKeyId) " of $keyId" else ""
        }
        return answer(message.accountId, "send to ${text(message.to)}$invite").let { SendRequestResponse { friends = it } }
    }

    override suspend fun cancelRequest(message: CancelRequestRequest) =
        answer(message.accountId, "cancel ${message.requestId}").let { CancelRequestResponse { friends = it } }

    override suspend fun acceptLetter(message: AcceptLetterRequest): AcceptLetterResponse {
        val key = if (message.presence.hasConfirmedKeyId) " with ${message.confirmedKeyId}" else ""
        return answer(message.accountId, "accept ${message.letterId}$key").let { AcceptLetterResponse { friends = it } }
    }

    override suspend fun declineLetter(message: DeclineLetterRequest) =
        answer(message.accountId, "decline ${message.letterId}").let { DeclineLetterResponse { friends = it } }

    override suspend fun removeFriend(message: RemoveFriendRequest) =
        answer(message.accountId, "remove ${message.friendId}").let { RemoveFriendResponse { friends = it } }

    override suspend fun confirmNewLock(message: ConfirmNewLockRequest) =
        answer(message.accountId, "confirm ${message.confirmedKeyId} of ${message.id}").let { ConfirmNewLockResponse { friends = it } }

    var maker = Address { userName = "ann" }
    var inviteKey: String? = null

    override suspend fun createInvite(message: CreateInviteRequest): CreateInviteResponse {
        answer(message.accountId, "invite")
        return CreateInviteResponse {
            maker = this@FakeFriends.maker
            ticket = InviteTicket {
                code = CODE
                inviteKey?.let { keyId = it }
            }
            expiresAt = time(5)
            inviteId = "i1"
        }
    }

    override suspend fun revokeInvite(message: RevokeInviteRequest) =
        answer(message.accountId, "revoke ${message.inviteId}").let { RevokeInviteResponse { friends = it } }

    override suspend fun addBlock(message: AddBlockRequest): AddBlockResponse {
        val target = when (val kind = message.target.kind) {
            is BlockTarget.Kind.Address -> "user ${text(kind.value)}"
            is BlockTarget.Kind.Domain -> "domain ${kind.value}"
            null -> "nothing"
        }
        return answer(message.accountId, "block $target").let { AddBlockResponse { friends = it } }
    }

    override suspend fun removeBlock(message: RemoveBlockRequest) =
        answer(message.accountId, "unblock ${message.blockId}").let { RemoveBlockResponse { friends = it } }
}

class FriendsRoutesTest {
    private suspend fun HttpClient.send(route: String, body: String? = null) = request("/api/v1/${route.substringAfter(' ')}") {
        method = HttpMethod(route.substringBefore(' '))
        signedIn()
        body?.let { json(it) }
    }

    private val sendBody = """{"address":"kim"}"""

    /** The routes that return [ApiFriends], with a body and the call of the service. */
    private val routes = listOf(
        Triple("GET friends", null, "get"),
        Triple("POST friends/requests", sendBody, "send to kim"),
        Triple("DELETE friends/requests/r%2F1", null, "cancel r/1"),
        Triple("POST friends/letters/l1/accept", "{}", "accept l1"),
        Triple("POST friends/letters/l1/accept", """{"confirmedKeyId":"x"}""", "accept l1 with x"),
        Triple("POST friends/letters/l1/decline", null, "decline l1"),
        Triple("DELETE friends/f1", null, "remove f1"),
        Triple("PUT friends/f1/lock", """{"confirmedKeyId":"x"}""", "confirm x of f1"),
        Triple("POST friends/blocks", """{"target":{"type":"ADDRESS","address":" kim@b.example "}}""", "block user kim@b.example"),
        Triple("POST friends/blocks", """{"target":{"type":"DOMAIN","domain":" b.example "}}""", "block domain b.example"),
        Triple("DELETE friends/blocks/b1", null, "unblock b1"),
        Triple("DELETE friends/invites/i%2F1", null, "revoke i/1"),
    )

    @Test
    fun returnsTheCompleteStateAfterEachCall() {
        val friends = FakeFriends()
        testGateway(friends = friends) {
            for ((route, body, call) in routes) {
                val response = client.send(route, body)
                assertEquals(HttpStatusCode.OK, response.status, route)
                assertEquals(everythingAsJson, response.bodyAsText(), route)
                assertEquals("no-store", response.headers[HttpHeaders.CacheControl])
                assertEquals(call, friends.calls.last())
            }
            assertEquals(routes.size, friends.calls.size)
        }
    }

    @Test
    fun sendsAddressAndInvite() {
        val friends = FakeFriends()
        testGateway(friends = friends) {
            client.send("POST friends/requests", """{"address":" kim@b.example\n"}""")
            client.send("POST friends/requests", """{"address":"kim","invite":{"code":"$CODE"}}""")
            client.send("POST friends/requests", """{"address":"kim@b.example","invite":{"code":"$CODE","keyId":"$KEY"}}""")
            assertEquals(
                listOf("send to kim@b.example", "send to kim with $CODE", "send to kim@b.example with $CODE of $KEY"),
                friends.calls,
            )
        }
    }

    /** The service gets no call. */
    @Test
    fun checksValues() = testGateway {
        for (address in listOf("", "Kim", "k i m", "@b.example", "kim@", "kim@b", "kim@B.example", "kim@b.example:443")) {
            client.send("POST friends/requests", """{"address":"$address"}""")
                .assertError(HttpStatusCode.BadRequest, ApiErrorCode.INVALID_ADDRESS)
            client.send("POST friends/blocks", """{"target":{"type":"ADDRESS","address":"$address"}}""")
                .assertError(HttpStatusCode.BadRequest, ApiErrorCode.INVALID_ADDRESS)
        }
        for (domain in listOf("", "b", "B.example", "*.b.example")) {
            client.send("POST friends/blocks", """{"target":{"type":"DOMAIN","domain":"$domain"}}""")
                .assertError(HttpStatusCode.BadRequest, ApiErrorCode.INVALID_ADDRESS)
        }
        val invites = listOf("""{"code":"short"}""", """{"code":"${CODE.uppercase()}"}""", """{"code":"$CODE","keyId":"x"}""", """{"keyId":"$KEY"}""")
        for (invite in invites) {
            val response = client.send("POST friends/requests", """{"address":"kim","invite":$invite}""")
            assertFalse(CODE in response.bodyAsText().lowercase())
            response.assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
        val bodies = listOf(
            "POST friends/requests" to "{}", "PUT friends/f1/lock" to "{}", "POST friends/blocks" to """{"target":{"type":"ALL"}}""",
        )
        for ((route, body) in bodies) client.send(route, body).assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
    }

    @Test
    fun limitsAndChecksBodies() = testGateway {
        for ((route, body) in routes) if (body != null) {
            client.send(route, """{"address":"${"a".repeat(1024 * 1024)}"}""")
                .assertError(HttpStatusCode.PayloadTooLarge, ApiErrorCode.PAYLOAD_TOO_LARGE)
            client.send(route).assertError(HttpStatusCode.UnsupportedMediaType, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE)
        }
    }

    @Test
    fun createsInviteLinks() {
        val friends = FakeFriends()
        testGateway(friends = friends, config = testConfig.copy(publicUrl = "http://books.local:8480/")) {
            val response = client.send("POST friends/invites")
            assertEquals(HttpStatusCode.Created, response.status)
            val link = "http://books.local:8480/invite#to=ann&code=$CODE"
            assertEquals(FriendInvite("i1", link, Instant.fromEpochSeconds(5)), response.read())

            friends.maker = kim()
            friends.inviteKey = KEY
            val withDomain = client.send("POST friends/invites").read<FriendInvite>()
            assertEquals("https://b.example/invite#to=kim@b.example&key=$KEY&code=$CODE", withDomain.link)
        }
    }

    @Test
    fun reportsErrors() {
        val notFound = GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.NOT_FOUND)
        val tooMany = GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.TOO_MANY_REQUESTS)
        val notAllowed = GrpcStatusCode.PERMISSION_DENIED to (403 to ApiErrorCode.FEDERATION_NOT_ALLOWED)
        val lockChanged = GrpcStatusCode.ABORTED to (409 to ApiErrorCode.LOCK_CHANGED)
        val alreadyFriends = GrpcStatusCode.ALREADY_EXISTS to (409 to ApiErrorCode.ALREADY_FRIENDS)
        val invalidAddress = GrpcStatusCode.INVALID_ARGUMENT to (400 to ApiErrorCode.INVALID_ADDRESS)
        val errors = mapOf(
            "GET friends" to mapOf(notFound),
            "POST friends/requests" to mapOf(
                invalidAddress, notAllowed, alreadyFriends, lockChanged, tooMany,
                GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.ADDRESS_BLOCKED),
            ),
            "DELETE friends/requests/r%2F1" to mapOf(notFound, alreadyFriends),
            "POST friends/letters/l1/accept" to
                mapOf(notFound, notAllowed, lockChanged, tooMany, GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.CONFLICT)),
            "POST friends/letters/l1/decline" to mapOf(notFound),
            "DELETE friends/f1" to mapOf(notFound),
            "PUT friends/f1/lock" to mapOf(notFound, lockChanged),
            "POST friends/blocks" to mapOf(invalidAddress, tooMany),
            "DELETE friends/blocks/b1" to mapOf(notFound),
            "DELETE friends/invites/i%2F1" to
                mapOf(notFound, GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.INVITE_USED)),
        )
        val friends = FakeFriends()
        testGateway(friends = friends) {
            assertEquals(routes.map { it.first }.toSet(), errors.keys)
            for ((route, body) in routes) {
                assertErrors(errors.getValue(route), { friends.failure = it }) { client.send(route, body) }
            }
            assertErrors(mapOf(tooMany), { friends.failure = it }) { client.send("POST friends/invites") }
        }
    }

    /** P-046: one call of the service for each request, whatever the service finds. */
    @Test
    fun makesNoOtherCallForARequest() {
        val friends = FakeFriends()
        testGateway(friends = friends) {
            val answers = List(3) {
                val response = client.send("POST friends/requests", sendBody)
                Triple(response.status, response.headers.entries().associate { it.key to it.value }, response.bodyAsText())
            }
            assertEquals(1, answers.distinct().size)
            assertEquals(List(3) { "send to kim" }, friends.calls)
            assertTrue(answers.first().third.isNotEmpty())
        }
    }
}
