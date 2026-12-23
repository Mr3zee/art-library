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
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

/** The gateway waits this time for a visit. */
private val VISIT_TIME_LIMIT = 32.seconds

/** The number of tries to get a room that is still current when the first message leaves. */
private const val MAX_TRIES = 3

/** The rooms of friends. No function logs who visits whom, or writes it to the database (P-049). */
internal class VisitServiceImpl(
    private val friends: Friends,
    private val libraries: OwnLibraries,
    private val places: Places,
    private val memory: VisitMemory,
) : VisitService {
    override fun readFriendLibrary(message: ReadFriendLibraryRequest): Flow<ReadFriendLibraryResponse> = flow {
        // The limit is for a slow reader too: the visit holds its memory until the last message leaves.
        val reason = withTimeout(VISIT_TIME_LIMIT) {
            places.withPlaceOf(message.accountId) { sendRoom(message) }
        }
        if (reason != null) {
            emit(ReadFriendLibraryResponse { part = ReadFriendLibraryResponse.Part.Closed(RoomClosed { this.reason = reason }) })
        }
    }

    /** Returns the reason when the room is closed, or `null` after the complete room. */
    private suspend fun FlowCollector<ReadFriendLibraryResponse>.sendRoom(message: ReadFriendLibraryRequest): RoomClosedReason? {
        repeat(MAX_TRIES) {
            val friend = friends.visitedFriend(message.accountId, message.friendId) ?: return RoomClosedReason.NOT_FRIENDS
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

    private fun headerMessage(header: SharedLibraryHeader) =
        ReadFriendLibraryResponse { part = ReadFriendLibraryResponse.Part.Header(header) }

    private fun batchMessage(batch: SharedLibraryBatch) =
        ReadFriendLibraryResponse { part = ReadFriendLibraryResponse.Part.Batch(batch) }

    override fun readFriendCover(message: ReadFriendCoverRequest): Flow<ReadFriendCoverResponse> = flow {
        val friend = friends.visitedFriend(message.accountId, message.friendId) ?: noCover()
        val key = libraries.findCover(friend.ownerId, message.itemId) ?: noCover()
        val size = if (message.presence.hasSize) message.size else SharedCoverSize.LARGE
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

    /** The same for an unknown friend, an unknown or hidden item, and an item without a cover. */
    private fun noCover(): Nothing = throw GrpcStatusCode.NOT_FOUND.asException("This cover doesn't exist.")
}
