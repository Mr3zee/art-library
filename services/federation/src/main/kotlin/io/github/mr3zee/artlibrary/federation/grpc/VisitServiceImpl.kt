package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.federation.friends.Friends
import io.github.mr3zee.artlibrary.federation.friends.VisitedFriend
import io.github.mr3zee.artlibrary.federation.parseId
import io.github.mr3zee.artlibrary.federation.remote.AskedWing
import io.github.mr3zee.artlibrary.federation.remote.ownFeatures
import io.github.mr3zee.artlibrary.federation.remote.RemoteFriend
import io.github.mr3zee.artlibrary.federation.remote.RemotePage
import io.github.mr3zee.artlibrary.federation.remote.RemotePlace
import io.github.mr3zee.artlibrary.federation.remote.RemoteVisits
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.friends.v1.FriendLibraryPage
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverResponse
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryResponse
import io.github.mr3zee.artlibrary.friends.v1.RoomClosed
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeMark
import kotlin.time.TimeSource
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.withTimeout
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

/** The gateway waits this time for a visit. */
private val VISIT_TIME_LIMIT = 32.seconds

/** The time for the answer of another instance. The rest is for the own checks. */
private val REMOTE_TIME_LIMIT = 30.seconds

/** The gateway waits 17 seconds for a cover. */
private val REMOTE_COVER_TIME_LIMIT = 15.seconds

/**
 * The rooms of friends. No function logs who visits whom, or writes it to the database (P-049).
 *
 * @param remote the friends on other instances, or `null` for an instance without a domain
 */
internal class VisitServiceImpl(
    private val friends: Friends,
    private val libraries: OwnLibraries,
    private val remote: RemoteVisits?,
    private val places: Places,
    private val memory: VisitMemory,
    private val tokens: PageTokens,
    private val coverPlaces: Places,
) : VisitService {
    override suspend fun readFriendLibrary(message: ReadFriendLibraryRequest): ReadFriendLibraryResponse {
        val start = TimeSource.Monotonic.markNow()
        val result = withTimeout(VISIT_TIME_LIMIT) {
            places.withPlaceOf(message.accountId) {
                val friend = friends.visitedFriend(message.accountId, message.friendId)
                if (friend == null) return@withPlaceOf readRemoteLibrary(message, start)
                try {
                    readOwnLibrary(friend, message)
                } catch (_: OwnerIsOffException) {
                    // The end of a friendship wins over a pause.
                    val isFriend = friends.visitedFriend(message.accountId, message.friendId) != null
                    VisitResult.Closed(if (isFriend) RoomClosedReason.PAUSED else RoomClosedReason.NOT_FRIENDS)
                }
            }
        }
        return ReadFriendLibraryResponse {
            this.result = when (result) {
                is VisitResult.Open -> ReadFriendLibraryResponse.Result.Page(result.page)
                is VisitResult.Closed -> ReadFriendLibraryResponse.Result.Closed(RoomClosed { reason = result.reason })
            }
        }
    }

    private sealed interface VisitResult {
        class Open(val page: FriendLibraryPage) : VisitResult
        class Closed(val reason: RoomClosedReason) : VisitResult
    }

    private fun ReadFriendLibraryRequest.knownVersion(): ByteString? =
        (from as? ReadFriendLibraryRequest.From.KnownVersion)?.value?.takeIf { it.size == VERSION_BYTES }

    private fun ReadFriendLibraryRequest.pageToken(): ByteString? = (from as? ReadFriendLibraryRequest.From.PageToken)?.value

    private suspend fun readOwnLibrary(friend: VisitedFriend, message: ReadFriendLibraryRequest): VisitResult {
        val visit = listOf("own user", message.accountId, "${friend.recordId}", "${friend.ownerId}", "${message.wing.number}")
        val token = message.pageToken()
        val place = token?.let { tokens.open(it, visit)?.let(PagePlace::parse) ?: return VisitResult.Closed(RoomClosedReason.CHANGED) }
        val owner = OwnLibraries.Owner(friend.ownerId, friend.ownerName, AskedWing(message.wing, ownFeatures(libraries.wings.open)))
        return memory.reserve(message.accountId) {
            val read = if (place != null) libraries.nextPage(owner, place) else libraries.firstPage(owner, message.knownVersion())
            val current = when (read) {
                OwnLibraries.PageRead.NoOwner -> return@reserve VisitResult.Closed(RoomClosedReason.NOT_FRIENDS)
                OwnLibraries.PageRead.TooLarge -> return@reserve VisitResult.Closed(RoomClosedReason.TOO_LARGE)
                OwnLibraries.PageRead.Changed -> return@reserve VisitResult.Closed(RoomClosedReason.CHANGED)
                is OwnLibraries.PageRead.Unchanged -> read.place
                is OwnLibraries.PageRead.Open -> read.next
            }
            // The end of a friendship wins over a change.
            val state = libraries.stateOf(owner, current)
            val isFriend = friends.visitedFriend(message.accountId, message.friendId) != null
            when {
                !isFriend || state == SnapshotState.NO_OWNER -> return@reserve VisitResult.Closed(RoomClosedReason.NOT_FRIENDS)
                state == SnapshotState.CHANGED -> return@reserve VisitResult.Closed(RoomClosedReason.CHANGED)
            }
            if (read !is OwnLibraries.PageRead.Open) return@reserve VisitResult.Open(unchangedPage(current.version))
            read.page.header?.let { friends.updateDisplayName(friend.recordId, friend.displayName, it.ownerDisplayName) }
            VisitResult.Open(read.page.toProto(if (read.page.hasNext) tokens.seal(current.toBytes(), visit) else null))
        }
    }

    private suspend fun readRemoteLibrary(message: ReadFriendLibraryRequest, start: TimeMark): VisitResult {
        val account = parseId(message.accountId)
        val friendId = parseId(message.friendId)
        if (remote == null || account == null || friendId == null) return VisitResult.Closed(RoomClosedReason.NOT_FRIENDS)
        val first = when (val access = remote.access(account, friendId)) {
            is RemoteVisits.Access.Closed -> return VisitResult.Closed(access.reason)
            is RemoteVisits.Access.Open -> access.friend
        }
        val token = message.pageToken()
        val place = token?.let {
            tokens.open(it, first.visitBy(message))?.let(RemotePlace::parse) ?: return VisitResult.Closed(RoomClosedReason.CHANGED)
        }
        // The visit holds none of the common memory during the call. Otherwise slow instances could stop all visits.
        val visit = when (val visit = remote.read(account, friendId, message.wing, place, message.knownVersion(), REMOTE_TIME_LIMIT - start.elapsedNow())) {
            is RemoteVisits.Visit.Closed -> return VisitResult.Closed(visit.reason)
            is RemoteVisits.Visit.Open -> visit
        }
        val page = visit.page as? RemotePage.Open
        return memory.reserve(message.accountId, page?.page?.memoryBytes ?: 0) {
            (remote.access(account, friendId) as? RemoteVisits.Access.Closed)?.let { return@reserve VisitResult.Closed(it.reason) }
            remote.finish(account, visit.friend, page?.page?.header?.ownerDisplayName)
            when (val answer = visit.page) {
                is RemotePage.Unchanged -> VisitResult.Open(unchangedPage(answer.version))
                is RemotePage.Open -> VisitResult.Open(
                    answer.page.toProto(answer.next?.let { tokens.seal(it.toBytes(), visit.friend.visitBy(message)) }),
                )

                RemotePage.TooLarge -> VisitResult.Closed(RoomClosedReason.TOO_LARGE)
            }
        }
    }

    /** A token works only for the same visitor, the same friendship, and the same wing. */
    private fun RemoteFriend.visitBy(message: ReadFriendLibraryRequest) =
        listOf("friend on another instance", message.accountId, "$recordId", "$friendshipId", "${destination.domain}", "${message.wing.number}")

    private fun unchangedPage(version: ByteString) = FriendLibraryPage {
        this.version = version
        unchanged = true
    }

    private fun LibraryPage.toProto(token: ByteString?) = FriendLibraryPage {
        val page = this@toProto
        version = page.version
        page.header?.let { library = it }
        firstItem = page.firstItem
        continuedReads = page.continuedReads
        items = page.items
        unknownItems = page.unknownItems
        token?.let { nextPageToken = it }
    }

    override fun readFriendCover(message: ReadFriendCoverRequest): Flow<ReadFriendCoverResponse> = flow {
        val friend = friends.visitedFriend(message.accountId, message.friendId)
        val size = if (message.presence.hasSize) message.size else SharedCoverSize.LARGE
        if (friend == null) return@flow sendRemoteCover(message, size)
        try {
            sendOwnCover(friend, message, size)
        } catch (_: OwnerIsOffException) {
            if (friends.visitedFriend(message.accountId, message.friendId) == null) noCover()
            paused()
        }
    }

    private suspend fun FlowCollector<ReadFriendCoverResponse>.sendOwnCover(
        friend: VisitedFriend, message: ReadFriendCoverRequest, size: SharedCoverSize,
    ) {
        val key = libraries.findCover(friend.ownerId, message.itemId) ?: noCover()
        libraries.readCover(key, size, ::noCover).collect { answer ->
            val isVisible = libraries.isVisible(friend.ownerId, message.itemId) &&
                friends.visitedFriend(message.accountId, message.friendId) != null
            when (val part = answer.part) {
                is ReadCoverResponse.Part.Header -> {
                    if (!isVisible) noCover()
                    emit(ReadFriendCoverResponse { this.part = ReadFriendCoverResponse.Part.Header(part.value.toShared()) })
                }

                is ReadCoverResponse.Part.Chunk -> {
                    if (!isVisible) throw GrpcStatusCode.ABORTED.asException("The cover isn't available any more.")
                    emit(ReadFriendCoverResponse { this.part = ReadFriendCoverResponse.Part.Chunk(part.value) })
                }

                null -> Unit
            }
        }
    }

    private suspend fun FlowCollector<ReadFriendCoverResponse>.sendRemoteCover(message: ReadFriendCoverRequest, size: SharedCoverSize) {
        if (remote == null) noCover()
        val account = parseId(message.accountId) ?: noCover()
        val friendId = parseId(message.friendId) ?: noCover()
        coverPlaces.withPlaceOf(message.accountId) {
            val cover = when (val visit = remote.readCover(account, friendId, message.itemId, size, REMOTE_COVER_TIME_LIMIT)) {
                RemoteVisits.CoverVisit.NoCover -> noCover()
                RemoteVisits.CoverVisit.Paused -> paused()
                RemoteVisits.CoverVisit.Offline -> throw GrpcStatusCode.UNAVAILABLE.asException("The other instance gave no valid answer.")
                is RemoteVisits.CoverVisit.Open -> visit.cover
            }
            memory.reserve(message.accountId, cover.size) {
                emit(ReadFriendCoverResponse { part = ReadFriendCoverResponse.Part.Header(cover.header) })
                for (chunk in cover.chunks()) {
                    if (remote.access(account, friendId) !is RemoteVisits.Access.Open) {
                        throw GrpcStatusCode.ABORTED.asException("The cover isn't available any more.")
                    }
                    emit(ReadFriendCoverResponse { part = ReadFriendCoverResponse.Part.Chunk(chunk) })
                }
            }
        }
    }

    private fun paused(): Nothing = throw GrpcStatusCode.FAILED_PRECONDITION.asException("The friendship is paused.")

    /** The same for an unknown friend, an unknown or hidden item, and an item without a cover. */
    private fun noCover(): Nothing = throw GrpcStatusCode.NOT_FOUND.asException("This cover doesn't exist.")
}
