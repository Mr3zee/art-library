package io.github.mr3zee.artlibrary.gateway.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.VisitResponse
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverResponse
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryResponse
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.gateway.AnswerLimits
import io.github.mr3zee.artlibrary.gateway.ApiException
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.github.mr3zee.artlibrary.gateway.covers.coverSizeName
import io.github.mr3zee.artlibrary.gateway.covers.respondImage
import io.github.mr3zee.artlibrary.gateway.defaultMessage
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.grpcStream
import io.github.mr3zee.artlibrary.gateway.respondLibrary
import io.github.mr3zee.artlibrary.gateway.setRequestLimit
import io.github.mr3zee.artlibrary.gateway.timeLimits
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.install
import io.ktor.server.http.HttpRequestLifecycle
import io.ktor.server.response.header
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import io.ktor.server.util.getOrFail
import kotlinx.coroutines.flow.Flow
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlin.io.encoding.Base64
import kotlin.time.Duration

private val VERSION_FORMAT = Base64.UrlSafe.withPadding(Base64.PaddingOption.ABSENT)

private val COVER_SIZES =
    mapOf("small" to SharedCoverSize.SMALL, "medium" to SharedCoverSize.MEDIUM, "large" to SharedCoverSize.LARGE)

private val COVER_ERRORS = mapOf(
    GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.FRIEND_PAUSED,
    GrpcStatusCode.UNAVAILABLE to ApiErrorCode.FRIEND_OFFLINE,
)

/** The room of a friend. No message of an exception here has an ID, because a log line must not show who visits whom (P-049). */
internal fun Route.visitRoutes(visits: VisitService, answers: AnswerLimits) {
    route("/friends/{friendId}/library") {
        stopWhenBrowserLeaves()
        get {
            setRequestLimit(call.application.timeLimits.visit)
            val friend = call.parameters.getOrFail("friendId")
            val version = call.request.queryParameters["version"]?.let(::parseVersion)
            val request = ReadFriendLibraryRequest {
                accountId = call.accountId
                friendId = friend
                version?.let { knownVersion = it }
            }
            call.respondLibrary(answers) { visits.readRoom(friend, request) }
        }
    }
    route("/friends/{friendId}/items/{itemId}/cover") {
        stopWhenBrowserLeaves()
        get {
            setRequestLimit(call.application.timeLimits.friendCover)
            val request = ReadFriendCoverRequest {
                accountId = call.accountId
                friendId = call.parameters.getOrFail("friendId")
                itemId = call.parameters.getOrFail("itemId")
                size = COVER_SIZES.getValue(call.coverSizeName())
            }
            call.respondCover(visits, request)
        }
    }
}

/** An account has only a few visits at the same time, so a visit without a visitor must end at once. */
private fun Route.stopWhenBrowserLeaves() = install(HttpRequestLifecycle) { cancelCallOnClose = true }

/** An unreadable version is an unknown version. */
private fun parseVersion(text: String): ByteString? = try {
    ByteString(VERSION_FORMAT.decode(text))
} catch (_: IllegalArgumentException) {
    null
}

private suspend fun VisitService.readRoom(friendId: String, request: ReadFriendLibraryRequest): VisitResponse {
    // The limit is for the complete stream, because the browser gets nothing before its end.
    suspend fun read() = grpcCall(timeout = Duration.INFINITE) { Room(friendId).apply { read(readFriendLibrary(request)) } }

    val first = read()
    val room = if (first.closedReason != RoomClosedReason.CHANGED) first else try {
        read()
    } catch (e: ApiException) {
        // The library changed, and the request has no time for a complete second read.
        throw if (e.status == HttpStatusCode.GatewayTimeout) closedRoom(RoomClosedReason.CHANGED) else e
    }
    room.closedReason?.let { throw closedRoom(it) }
    return room.toApi()
}

/** The messages of one visit. */
private class Room(private val friendId: String) {
    private var header: SharedLibraryHeader? = null
    private val items = mutableListOf<VisitedItem>()

    /** Not `null`: the other messages don't count. */
    var closedReason: RoomClosedReason? = null
        private set

    suspend fun read(messages: Flow<ReadFriendLibraryResponse>) = messages.collect { message ->
        when (val part = message.part) {
            is ReadFriendLibraryResponse.Part.Header -> header = part.value
            is ReadFriendLibraryResponse.Part.Batch -> part.value.items.mapTo(items) { it.toApi(friendId) }
            is ReadFriendLibraryResponse.Part.Closed -> closedReason = part.value.reason
            null -> error("A visit has a message without a part.")
        }
    }

    fun toApi(): VisitResponse {
        val header = checkNotNull(header) { "A visit has no header." }
        val version = VERSION_FORMAT.encode(header.version.toByteArray())
        if (header.unchanged) return VisitResponse(version)
        check(items.size == header.itemCount) { "A visit has ${items.size} of ${header.itemCount} items." }
        return VisitResponse(version, header.toApi(items))
    }
}

private fun closedRoom(reason: RoomClosedReason): ApiException {
    val (status, code) = when (reason) {
        RoomClosedReason.NOT_FRIENDS -> HttpStatusCode.NotFound to ApiErrorCode.NOT_FRIENDS
        RoomClosedReason.PAUSED -> HttpStatusCode.Conflict to ApiErrorCode.FRIEND_PAUSED
        RoomClosedReason.INCOMPATIBLE -> HttpStatusCode.Conflict to ApiErrorCode.FRIEND_INCOMPATIBLE
        RoomClosedReason.TOO_LARGE -> HttpStatusCode.Conflict to ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE
        RoomClosedReason.OFFLINE, RoomClosedReason.CHANGED, RoomClosedReason.UNSPECIFIED, is RoomClosedReason.UNRECOGNIZED ->
            HttpStatusCode.ServiceUnavailable to ApiErrorCode.FRIEND_OFFLINE
    }
    return ApiException(status, code, defaultMessage(code))
}

/** The answer has no tag, because a tag with the key is a hash of the image. */
private suspend fun ApplicationCall.respondCover(visits: VisitService, request: ReadFriendCoverRequest) {
    // The federation service holds the complete image before the first message, so this message needs more time.
    grpcStream(visits.readFriendCover(request), COVER_ERRORS, application.timeLimits.friendCover) { next ->
        val header = (next()?.part as? ReadFriendCoverResponse.Part.Header)?.value
            ?: error("The first message of a friend's cover isn't the header.")
        response.header(HttpHeaders.CacheControl, if (header.fallback) "private, max-age=60" else "private, max-age=900")
        respondImage(ContentType.Image.JPEG, header.totalBytes, name = "of a friend") {
            next()?.let { message ->
                (message.part as? ReadFriendCoverResponse.Part.Chunk)?.value
                    ?: error("A friend's cover has a message without a chunk.")
            }
        }
    }
}
