package io.github.mr3zee.artlibrary.gateway.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.VisitPage
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.Wing as SharedWing
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverResponse
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryResponse
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.gateway.AnswerLimits
import io.github.mr3zee.artlibrary.gateway.ApiException
import io.github.mr3zee.artlibrary.gateway.LARGEST_COMPLETE_BODY
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.github.mr3zee.artlibrary.gateway.books.toApi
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
import io.ktor.server.response.respond
import io.ktor.server.response.respondBytes
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import io.ktor.server.util.getOrFail
import kotlin.io.encoding.Base64
import kotlin.time.Duration
import kotlinx.coroutines.CancellationException
import kotlinx.io.Buffer
import kotlinx.io.bytestring.ByteString
import kotlinx.io.readByteString
import kotlinx.io.write
import kotlinx.rpc.grpc.GrpcStatusCode

/** The format of a version and of a page. */
private val VERSION_FORMAT = Base64.UrlSafe.withPadding(Base64.PaddingOption.ABSENT)

private val COVER_SIZES =
    mapOf("small" to SharedCoverSize.SMALL, "medium" to SharedCoverSize.MEDIUM, "large" to SharedCoverSize.LARGE)

private val COVER_ERRORS = mapOf(
    GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.FRIEND_PAUSED,
    GrpcStatusCode.UNAVAILABLE to ApiErrorCode.FRIEND_OFFLINE,
)

/** The room of a friend. No message of an exception here has an ID, because a log line must not show who visits whom (P-049). */
internal fun Route.visitRoutes(visits: VisitService, catalog: CatalogService, answers: AnswerLimits) {
    route("/friends/{friendId}/library") {
        stopWhenBrowserLeaves()
        get {
            setRequestLimit(call.application.timeLimits.visit)
            val friend = call.parameters.getOrFail("friendId")
            val parameters = call.request.queryParameters
            val page = parameters["page"]
            val version = parameters["version"]?.let(::parseBytes)
            // A missing or an unknown name is one more wing that the friend doesn't show.
            val shownWing = Wing.entries.find { it.name == parameters["wing"] }?.toShared() ?: SharedWing.UNSPECIFIED
            val request = ReadFriendLibraryRequest {
                accountId = call.accountId
                friendId = friend
                wing = shownWing
                // The federation service answers a wrong page as one of an old version.
                if (page != null) from = ReadFriendLibraryRequest.From.PageToken(parseBytes(page) ?: ByteString())
                else version?.let { from = ReadFriendLibraryRequest.From.KnownVersion(it) }
            }
            call.respondLibrary(answers) { visits.readPage(friend, request) }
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
        post("/copy") {
            setRequestLimit(call.application.timeLimits.upload)
            val image = visits.readCover(
                account = call.accountId,
                friend = call.parameters.getOrFail("friendId"),
                item = call.parameters.getOrFail("itemId"),
                timeout = call.application.timeLimits.friendCover,
            )
            // The catalog makes the same checks as for the upload of a user, and builds the image again.
            val response = grpcCall(mapOf(GrpcStatusCode.INVALID_ARGUMENT to ApiErrorCode.INVALID_COVER)) {
                catalog.uploadCover(
                    UploadCoverRequest {
                        accountId = call.accountId
                        content = image
                        contentType = ContentType.Image.JPEG.toString()
                    },
                )
            }
            call.respond(HttpStatusCode.Created, response.cover.toApi())
        }
    }
}

/** An account has only a few visits at the same time, so a visit without a visitor must end at once. */
private fun Route.stopWhenBrowserLeaves() = install(HttpRequestLifecycle) { cancelCallOnClose = true }

/** Returns `null` for an unreadable text. An unreadable version is an unknown one. */
private fun parseBytes(text: String): ByteString? = try {
    ByteString(VERSION_FORMAT.decode(text))
} catch (_: IllegalArgumentException) {
    null
}

private suspend fun VisitService.readPage(friendId: String, request: ReadFriendLibraryRequest): VisitPage {
    val page = when (val result = grpcCall(timeout = Duration.INFINITE) { readFriendLibrary(request) }.result) {
        is ReadFriendLibraryResponse.Result.Page -> result.value
        is ReadFriendLibraryResponse.Result.Closed -> throw closedRoom(result.value.reason)
        null -> error("A visit has an answer without a result.")
    }
    return VisitPage(
        version = VERSION_FORMAT.encode(page.version.toByteArray()),
        room = if (page.presence.hasLibrary) page.library.toApi() else null,
        firstItem = page.firstItem,
        continuedReads = page.continuedReads.map { it.toApi() },
        items = page.items.map { it.toApi(friendId) },
        unknownItems = page.unknownItems,
        nextPage = if (page.presence.hasNextPageToken) VERSION_FORMAT.encode(page.nextPageToken.toByteArray()) else null,
    )
}

private fun closedRoom(reason: RoomClosedReason): ApiException {
    val (status, code) = when (reason) {
        RoomClosedReason.NOT_FRIENDS -> HttpStatusCode.NotFound to ApiErrorCode.NOT_FRIENDS
        RoomClosedReason.PAUSED -> HttpStatusCode.Conflict to ApiErrorCode.FRIEND_PAUSED
        RoomClosedReason.INCOMPATIBLE -> HttpStatusCode.Conflict to ApiErrorCode.FRIEND_INCOMPATIBLE
        RoomClosedReason.TOO_LARGE -> HttpStatusCode.Conflict to ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE
        RoomClosedReason.CHANGED -> HttpStatusCode.Conflict to ApiErrorCode.FRIEND_LIBRARY_CHANGED
        RoomClosedReason.CHECKING_KEY -> HttpStatusCode.Conflict to ApiErrorCode.FRIEND_LOCK_CHECK
        RoomClosedReason.OFFLINE, RoomClosedReason.UNSPECIFIED, is RoomClosedReason.UNRECOGNIZED ->
            HttpStatusCode.ServiceUnavailable to ApiErrorCode.FRIEND_OFFLINE
    }
    return ApiException(status, code, defaultMessage(code))
}

/** Reads the largest image that the catalog accepts as an upload. */
private suspend fun VisitService.readCover(account: String, friend: String, item: String, timeout: Duration): ByteString {
    for (coverSize in listOf(SharedCoverSize.LARGE, SharedCoverSize.MEDIUM)) {
        val request = ReadFriendCoverRequest {
            accountId = account
            friendId = friend
            itemId = item
            size = coverSize
        }
        val image = grpcStream(readFriendCover(request), COVER_ERRORS, timeout) { next ->
            val header = next()?.coverHeader() ?: error("A friend's cover has no message.")
            if (header.totalBytes > BookLimits.COVER_MAX_BYTES) return@grpcStream null
            readImage(header) { next()?.coverChunk() }
        }
        if (image != null) return image
    }
    throw ApiException(HttpStatusCode.BadRequest, ApiErrorCode.INVALID_COVER, "The cover of the friend is too large.")
}

private fun ReadFriendCoverResponse.coverHeader(): SharedCoverHeader = (part as? ReadFriendCoverResponse.Part.Header)?.value
    ?: error("The first message of a friend's cover isn't the header.")

private fun ReadFriendCoverResponse.coverChunk(): ByteString = (part as? ReadFriendCoverResponse.Part.Chunk)?.value
    ?: error("A friend's cover has a message without a chunk.")

/**
 * Returns the image only when all its bytes are there. It fails when the stream ends too early or is too long.
 *
 * @param nextChunk returns `null` after the last chunk
 */
private suspend fun readImage(header: SharedCoverHeader, nextChunk: suspend () -> ByteString?): ByteString {
    val content = Buffer()
    while (true) {
        content.write(nextChunk() ?: break)
        check(content.size <= header.totalBytes) { "A friend's cover is larger than ${header.totalBytes} bytes." }
    }
    check(content.size == header.totalBytes) { "A friend's cover has ${content.size} of ${header.totalBytes} bytes." }
    return content.readByteString()
}

/**
 * Sends the cover of a friend's item to the browser. An error before the first message of [visits] has the answer of [COVER_ERRORS].
 *
 * What happens after a later failure depends on the size of the image, because a status can't change after the start of an answer:
 * - Up to [LARGEST_COMPLETE_BODY], the answer starts after the last byte arrived. So a failure gives a normal error (P-197), see [readSmallImage].
 * - A larger image goes to the browser while it arrives. The status 200 is sent then, so a failure ends the connection.
 *
 * The answer has no tag, because a tag with the key is a hash of the image.
 */
private suspend fun ApplicationCall.respondCover(visits: VisitService, request: ReadFriendCoverRequest) {
    // The federation service holds the complete image before the first message, so this message needs more time.
    grpcStream(visits.readFriendCover(request), COVER_ERRORS, application.timeLimits.friendCover) { next ->
        val header = next()?.coverHeader() ?: error("A friend's cover has no message.")
        if (header.totalBytes <= LARGEST_COMPLETE_BODY) {
            val image = readSmallImage(header) { next()?.coverChunk() }
            // Only now: the browser must not store an error.
            allowBrowserToStore(header)
            respondBytes(image.toByteArray(), ContentType.Image.JPEG)
        } else {
            allowBrowserToStore(header)
            respondImage(ContentType.Image.JPEG, header.totalBytes, name = "of a friend") { next()?.coverChunk() }
        }
    }
}

/** A fallback is larger than the size that the browser asked for, and the next request can get the right one. */
private fun ApplicationCall.allowBrowserToStore(header: SharedCoverHeader) =
    response.header(HttpHeaders.CacheControl, if (header.fallback) "private, max-age=60" else "private, max-age=900")

/** Reads the image before the answer starts. Each failure becomes the one answer of [coverDidNotArrive]. */
private suspend fun readSmallImage(header: SharedCoverHeader, nextChunk: suspend () -> ByteString?): ByteString = try {
    readImage(header, nextChunk)
} catch (e: CancellationException) {
    // The browser left, so nobody gets an answer.
    throw e
} catch (e: Exception) {
    throw coverDidNotArrive(e)
}

/**
 * The answer for a cover that stopped on its way: the same as for a friend's instance that is offline. The reader must not learn whether the friend hid the
 * item in this moment, ended the friendship, or has a broken instance.
 *
 * @param cause only for the log of this instance
 */
private fun coverDidNotArrive(cause: Exception) =
    ApiException(HttpStatusCode.ServiceUnavailable, ApiErrorCode.FRIEND_OFFLINE, defaultMessage(ApiErrorCode.FRIEND_OFFLINE), cause)
