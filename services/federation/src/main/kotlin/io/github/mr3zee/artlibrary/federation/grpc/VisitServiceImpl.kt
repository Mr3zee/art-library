package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.federation.friends.Friends
import io.github.mr3zee.artlibrary.federation.friends.VisitedFriend
import io.github.mr3zee.artlibrary.federation.grpc.OwnLibraries
import io.github.mr3zee.artlibrary.federation.grpc.SnapshotState
import io.github.mr3zee.artlibrary.federation.grpc.VisitMemory
import io.github.mr3zee.artlibrary.federation.grpc.toShared
import io.github.mr3zee.artlibrary.federation.grpc.unchangedHeader
import io.github.mr3zee.artlibrary.federation.parseId
import io.github.mr3zee.artlibrary.federation.remote.RemoteRoom
import io.github.mr3zee.artlibrary.federation.remote.RemoteVisits
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryBatch
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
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
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

/** The gateway waits this time for a visit. */
private val VISIT_TIME_LIMIT = 32.seconds

/** The time for the answer of another instance. The rest is for the messages to the gateway. */
private val REMOTE_TIME_LIMIT = 30.seconds

/** The gateway waits 17 seconds for a cover. */
private val REMOTE_COVER_TIME_LIMIT = 15.seconds

/** The number of tries to get a room that is still current when the first message leaves. */
private const val MAX_TRIES = 3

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
    private val coverPlaces: Places,
) : VisitService {
    override fun readFriendLibrary(message: ReadFriendLibraryRequest): Flow<ReadFriendLibraryResponse> = flow {
        val start = TimeSource.Monotonic.markNow()
        // The limit is for a slow reader too: the visit holds its memory until the last message leaves.
        val reason = withTimeout(VISIT_TIME_LIMIT) {
            places.withPlaceOf(message.accountId) { sendRoom(message, start) }
        }
        if (reason != null) {
            emit(ReadFriendLibraryResponse { part = ReadFriendLibraryResponse.Part.Closed(RoomClosed { this.reason = reason }) })
        }
    }

    /** Returns the reason when the room is closed, or `null` after the complete room. */
    private suspend fun FlowCollector<ReadFriendLibraryResponse>.sendRoom(
        message: ReadFriendLibraryRequest,
        start: TimeMark,
    ): RoomClosedReason? {
        repeat(MAX_TRIES) {
            val friend = friends.visitedFriend(message.accountId, message.friendId) ?: return sendRemoteRoom(message, start)
            // The size isn't known before the read, so the visit reserves the memory of a large room.
            when (val end = memory.reserve(message.accountId) { reservation -> sendRoom(friend, message, reservation) }) {
                VisitEnd.Complete -> return null
                VisitEnd.Outdated -> Unit
                is VisitEnd.Closed -> return end.reason
            }
        }
        // The library changes faster than this service reads it. The gateway handles a second CHANGED in the same way.
        return RoomClosedReason.OFFLINE
    }

    private sealed interface VisitEnd {
        data object Complete : VisitEnd

        /** The library changed before the first message, so a new try is possible. */
        data object Outdated : VisitEnd
        class Closed(val reason: RoomClosedReason) : VisitEnd
    }

    private suspend fun FlowCollector<ReadFriendLibraryResponse>.sendRoom(
        friend: VisitedFriend,
        message: ReadFriendLibraryRequest,
        reservation: VisitMemory.Reservation,
    ): VisitEnd {
        val (room, snapshot) = when (val prepared = libraries.prepare(friend.ownerId, friend.ownerName)) {
            OwnLibraries.Prepared.NoOwner -> return VisitEnd.Closed(RoomClosedReason.NOT_FRIENDS)
            OwnLibraries.Prepared.TooLarge -> return VisitEnd.Closed(RoomClosedReason.TOO_LARGE)
            is OwnLibraries.Prepared.Open -> prepared.room to prepared.snapshot
        }
        val isKnown = message.presence.hasKnownVersion && message.knownVersion == room.header.version
        reservation.resizeTo(room.memoryBytes)

        /** The end of a friendship wins over a change. */
        suspend fun findReasonToClose(): RoomClosedReason? {
            val state = snapshot.state()
            val isFriend = friends.visitedFriend(message.accountId, message.friendId) != null
            return when {
                !isFriend || state == SnapshotState.NO_OWNER -> RoomClosedReason.NOT_FRIENDS
                state == SnapshotState.CHANGED -> RoomClosedReason.CHANGED
                else -> null
            }
        }

        val first = findReasonToClose()
        if (first == RoomClosedReason.CHANGED) return VisitEnd.Outdated
        if (first != null) return VisitEnd.Closed(first)
        emit(headerMessage(if (isKnown) unchangedHeader(room.header.version) else room.header))
        if (!isKnown) for (batch in room.batches) {
            findReasonToClose()?.let { return VisitEnd.Closed(it) }
            emit(batchMessage(batch))
        }
        findReasonToClose()?.let { return VisitEnd.Closed(it) }
        friends.updateDisplayName(friend.recordId, friend.displayName, room.header.ownerDisplayName)
        return VisitEnd.Complete
    }

    private suspend fun FlowCollector<ReadFriendLibraryResponse>.sendRemoteRoom(
        message: ReadFriendLibraryRequest,
        start: TimeMark,
    ): RoomClosedReason? {
        if (remote == null) return RoomClosedReason.NOT_FRIENDS
        val account = parseId(message.accountId) ?: return RoomClosedReason.NOT_FRIENDS
        val friendId = parseId(message.friendId) ?: return RoomClosedReason.NOT_FRIENDS
        val knownVersion = if (message.presence.hasKnownVersion) message.knownVersion.takeIf { it.size == VERSION_BYTES } else null
        // The visit holds none of the common memory during the call. Otherwise slow instances could stop all visits.
        val visit = when (val visit = remote.read(account, friendId, knownVersion, REMOTE_TIME_LIMIT - start.elapsedNow())) {
            is RemoteVisits.Visit.Closed -> return visit.reason
            is RemoteVisits.Visit.Open -> visit
        }
        suspend fun findReasonToClose() = (remote.access(account, friendId) as? RemoteVisits.Access.Closed)?.reason
        when (val room = visit.room) {
            is RemoteRoom.Unchanged -> {
                findReasonToClose()?.let { return it }
                emit(headerMessage(unchangedHeader(room.version)))
                findReasonToClose()?.let { return it }
                remote.finish(account, visit.friend, displayName = null)
            }

            is RemoteRoom.Open -> memory.reserve(message.accountId, room.room.memoryBytes) {
                findReasonToClose()?.let { return@reserve it }
                emit(headerMessage(room.room.header))
                for (batch in room.room.batches) {
                    findReasonToClose()?.let { return@reserve it }
                    emit(batchMessage(batch))
                }
                findReasonToClose()?.let { return@reserve it }
                remote.finish(account, visit.friend, room.room.header.ownerDisplayName)
                null
            }?.let { return it }
        }
        return null
    }

    private fun headerMessage(header: SharedLibraryHeader) =
        ReadFriendLibraryResponse { part = ReadFriendLibraryResponse.Part.Header(header) }

    private fun batchMessage(batch: SharedLibraryBatch) =
        ReadFriendLibraryResponse { part = ReadFriendLibraryResponse.Part.Batch(batch) }

    override fun readFriendCover(message: ReadFriendCoverRequest): Flow<ReadFriendCoverResponse> = flow {
        val friend = friends.visitedFriend(message.accountId, message.friendId)
        val size = if (message.presence.hasSize) message.size else SharedCoverSize.LARGE
        if (friend == null) return@flow sendRemoteCover(message, size)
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
                RemoteVisits.CoverVisit.Paused -> throw GrpcStatusCode.FAILED_PRECONDITION.asException("The friendship is paused.")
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

    /** The same for an unknown friend, an unknown or hidden item, and an item without a cover. */
    private fun noCover(): Nothing = throw GrpcStatusCode.NOT_FOUND.asException("This cover doesn't exist.")
}
