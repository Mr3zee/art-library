package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.CoverHeader
import io.github.mr3zee.artlibrary.catalog.v1.CoverSize
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.federation.friends.Friends
import io.github.mr3zee.artlibrary.federation.friends.VisitedFriend
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverResponse
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryResponse
import io.github.mr3zee.artlibrary.friends.v1.RoomClosed
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterRequest
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withTimeout
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.asException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode

/** The gateway waits this time for a visit. */
private val VISIT_TIME_LIMIT = 32.seconds

/** The number of tries to get a room that is still current when the first message leaves. */
private const val MAX_TRIES = 3

/**
 * The reads of complete libraries at the same time, for all visits. Each one holds a connection to the database of
 * `library` for up to 0.5 seconds, and the owners need the 10 connections for their own work. The limit also covers the
 * memory of a read that only compares the version.
 */
internal const val MAX_LIBRARY_READS = 4

private const val MAX_EDITIONS_PER_CALL = 500

/** The rooms of friends on this instance. No function logs who visits whom, or writes it to the database (P-049). */
internal class VisitServiceImpl(
    private val friends: Friends,
    private val sharing: SharingService,
    private val catalog: CatalogService,
    private val limits: VisitLimits,
) : VisitService {
    private val libraryReads = Semaphore(MAX_LIBRARY_READS)

    override fun readFriendLibrary(message: ReadFriendLibraryRequest): Flow<ReadFriendLibraryResponse> = flow {
        // The limit is for a slow reader too: the visit holds its memory until the last message leaves.
        val reason = withTimeout(VISIT_TIME_LIMIT) {
            limits.withVisitOf(message.accountId) { sendRoom(message) }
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
            when (val end = limits.withMemory { memory -> sendRoom(friend, message, memory) }) {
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
        memory: VisitLimits.Reservation,
    ): VisitEnd {
        val (room, access) = when (val prepared = prepare(friend, message)) {
            is Prepared.Closed -> return VisitEnd.Closed(prepared.reason)
            is Prepared.Open -> prepared
        }
        val isKnown = message.presence.hasKnownVersion && message.knownVersion == room.header.version
        memory.resizeTo(room.memoryBytes)

        val first = access.findReasonToClose()
        if (first == RoomClosedReason.CHANGED) return VisitEnd.Outdated
        if (first != null) return VisitEnd.Closed(first)
        val header = if (isKnown) unchanged(room.header) else room.header
        emit(ReadFriendLibraryResponse { part = ReadFriendLibraryResponse.Part.Header(header) })
        if (!isKnown) for (batch in room.batches) {
            access.findReasonToClose()?.let { return VisitEnd.Closed(it) }
            emit(ReadFriendLibraryResponse { part = ReadFriendLibraryResponse.Part.Batch(batch) })
        }
        access.findReasonToClose()?.let { return VisitEnd.Closed(it) }
        friends.updateDisplayName(friend, room.header.ownerDisplayName)
        return VisitEnd.Complete
    }

    private sealed interface Prepared {
        data class Open(val room: Room, val access: Access) : Prepared
        class Closed(val reason: RoomClosedReason) : Prepared
    }

    /** The answers of `library` and `catalog` are free after this function. Only the room stays. */
    private suspend fun prepare(friend: VisitedFriend, message: ReadFriendLibraryRequest): Prepared {
        val ownerId = friend.ownerId.toString()
        val shared = when (val read = readLibrary(ownerId)) {
            is LibraryRead.Closed -> return Prepared.Closed(read.reason)
            is LibraryRead.Open -> read.response
        }
        val (editions, missing) = readEditions(shared.library.items.map { it.editionId }.distinct())
        val room = buildRoom(shared, friend.ownerName, editions, missing) ?: return Prepared.Closed(RoomClosedReason.TOO_LARGE)
        return Prepared.Open(room, Access(message, ownerId, shared.version, shared.sharingCounter))
    }

    private fun unchanged(header: SharedLibraryHeader) = SharedLibraryHeader {
        version = header.version
        unchanged = true
    }

    /** Checks if the visitor can still get the data that the service read at the start. */
    private inner class Access(
        private val message: ReadFriendLibraryRequest,
        private val ownerId: String,
        private val version: ByteString,
        private var counter: Long,
    ) {
        /** Returns `null` when the next message can leave. The end of a friendship wins over a change. */
        suspend fun findReasonToClose(): RoomClosedReason? {
            val change = findChange()
            val isFriend = friends.visitedFriend(message.accountId, message.friendId) != null
            return if (isFriend) change else RoomClosedReason.NOT_FRIENDS
        }

        /**
         * The counter also changes for data that the visitor can't see, so only the version counts. One read covers all
         * changes before it. The loop compares again, because the owner can change something during the read.
         */
        private suspend fun findChange(): RoomClosedReason? {
            while (true) {
                val current = findInBackend { sharing.getSharingCounter(GetSharingCounterRequest { accountId = ownerId }) }
                    ?: return RoomClosedReason.NOT_FRIENDS
                if (current.sharingCounter == counter) return null
                when (val read = readLibrary(ownerId)) {
                    // A library that is too large now has another version too.
                    is LibraryRead.Closed -> return read.reason.takeIf { it != RoomClosedReason.TOO_LARGE } ?: RoomClosedReason.CHANGED
                    is LibraryRead.Open -> {
                        if (read.response.version != version) return RoomClosedReason.CHANGED
                        counter = read.response.sharingCounter
                    }
                }
            }
        }
    }

    private sealed interface LibraryRead {
        class Open(val response: GetSharedLibraryResponse) : LibraryRead
        class Closed(val reason: RoomClosedReason) : LibraryRead
    }

    private suspend fun readLibrary(ownerId: String): LibraryRead = try {
        val response = callBackend(
            GrpcStatusCode.NOT_FOUND,
            GrpcStatusCode.RESOURCE_EXHAUSTED,
            timeLimit = VISIT_TIME_LIMIT,
        ) {
            libraryReads.withPermit { sharing.getSharedLibrary(GetSharedLibraryRequest { accountId = ownerId }) }
        }
        LibraryRead.Open(response)
    } catch (e: GrpcStatusException) {
        when (e.status.statusCode) {
            GrpcStatusCode.NOT_FOUND -> LibraryRead.Closed(RoomClosedReason.NOT_FRIENDS)
            GrpcStatusCode.RESOURCE_EXHAUSTED -> LibraryRead.Closed(RoomClosedReason.TOO_LARGE)
            else -> throw e
        }
    }

    /**
     * Returns the editions by their IDs, and the IDs that the catalog doesn't have. A log line about them would show the visit
     * to the administrator (P-049). The gateway logs them when the owner loads the library.
     */
    private suspend fun readEditions(ids: List<String>): Pair<Map<String, Edition>, Set<String>> {
        val editions = ids.chunked(MAX_EDITIONS_PER_CALL).flatMap { part ->
            callBackend { catalog.getEditions(GetEditionsRequest { this.ids = part }) }.editions
        }.associateBy { it.id }
        return editions to ids.toSet() - editions.keys
    }

    override fun readFriendCover(message: ReadFriendCoverRequest): Flow<ReadFriendCoverResponse> = flow {
        val friend = friends.visitedFriend(message.accountId, message.friendId) ?: noCover()
        val editionId = findSharedEdition(friend, message.itemId) ?: noCover()
        val edition = callBackend { catalog.getEditions(GetEditionsRequest { ids = listOf(editionId) }) }.editions.singleOrNull()
        if (edition == null || !edition.presence.hasCover) noCover()

        val request = ReadCoverRequest {
            coverKey = edition.cover.key
            size = if (message.presence.hasSize) message.size.toCatalog() else CoverSize.LARGE
        }
        catalog.readCover(request).catch { e ->
            if (e !is GrpcStatusException) throw e
            if (e.status.statusCode == GrpcStatusCode.NOT_FOUND) noCover()
            throw backendFailure(e)
        }.collect { answer ->
            val isVisible = findSharedEdition(friend, message.itemId) != null &&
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

    private suspend fun findSharedEdition(friend: VisitedFriend, itemId: String): String? = findInBackend {
        sharing.getSharedItem(GetSharedItemRequest {
            accountId = friend.ownerId.toString()
            this.itemId = itemId
        })
    }?.editionId

    /** The same for an unknown friend, an unknown or hidden item, and an item without a cover. */
    private fun noCover(): Nothing = throw GrpcStatusCode.NOT_FOUND.asException("This cover doesn't exist.")
}

private fun SharedCoverSize.toCatalog(): CoverSize = when (this) {
    SharedCoverSize.SMALL -> CoverSize.SMALL
    SharedCoverSize.MEDIUM -> CoverSize.MEDIUM
    SharedCoverSize.LARGE, SharedCoverSize.UNSPECIFIED, is SharedCoverSize.UNRECOGNIZED -> CoverSize.LARGE
}

private fun CoverHeader.toShared() = SharedCoverHeader {
    totalBytes = this@toShared.totalBytes
    width = this@toShared.width
    height = this@toShared.height
    fallback = this@toShared.fallback
}
