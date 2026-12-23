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
import kotlin.time.TimeMark
import kotlin.time.TimeSource
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.asException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import org.slf4j.LoggerFactory

/** The gateway waits this time for a visit. */
private val VISIT_TIME_LIMIT = 32.seconds

/** The number of tries to get a room that is still current when the first message leaves. */
private const val MAX_TRIES = 3

/**
 * The reads of complete libraries at the same time, for all visits. Each one holds a connection to the database of
 * `library` for up to 0.5 seconds, and the owners need the 10 connections for their own work.
 */
internal const val MAX_LIBRARY_READS = 4

private const val MAX_EDITIONS_PER_CALL = 500

/** The rooms of friends on this instance. No function logs who visits whom, or writes it to the database (P-049). */
internal class VisitServiceImpl(
    private val friends: Friends,
    private val sharing: SharingService,
    private val catalog: CatalogService,
) : VisitService {
    private val libraryReads = Semaphore(MAX_LIBRARY_READS)

    override fun readFriendLibrary(message: ReadFriendLibraryRequest): Flow<ReadFriendLibraryResponse> = flow {
        val reason = sendRoom(message)
        if (reason != null) {
            emit(ReadFriendLibraryResponse { part = ReadFriendLibraryResponse.Part.Closed(RoomClosed { this.reason = reason }) })
        }
    }

    /** Returns the reason when the room is closed, or `null` after the complete room. */
    private suspend fun FlowCollector<ReadFriendLibraryResponse>.sendRoom(message: ReadFriendLibraryRequest): RoomClosedReason? {
        val deadline = TimeSource.Monotonic.markNow() + VISIT_TIME_LIMIT
        repeat(MAX_TRIES) {
            val friend = friends.visitedFriend(message.accountId, message.friendId) ?: return RoomClosedReason.NOT_FRIENDS
            val shared = when (val read = readLibrary(friend.ownerId.toString(), deadline)) {
                is LibraryRead.Closed -> return read.reason
                is LibraryRead.Open -> read.response
            }
            val (editions, missing) = readEditions(shared.library.items.map { it.editionId }.distinct())
            val room = buildRoom(shared, editions, missing) ?: return RoomClosedReason.TOO_LARGE
            val access = Access(message, friend.ownerId.toString(), shared, deadline)

            val first = access.findReasonToClose()
            if (first == RoomClosedReason.CHANGED) return@repeat
            if (first != null) return first
            val isKnown = message.presence.hasKnownVersion && message.knownVersion == room.header.version
            val header = if (isKnown) unchanged(room.header) else room.header
            emit(ReadFriendLibraryResponse { part = ReadFriendLibraryResponse.Part.Header(header) })
            if (!isKnown) for (batch in room.batches) {
                access.findReasonToClose()?.let { return it }
                emit(ReadFriendLibraryResponse { part = ReadFriendLibraryResponse.Part.Batch(batch) })
            }
            access.findReasonToClose()?.let { return it }
            friends.updateDisplayName(friend, shared.library.ownerDisplayName)
            return null
        }
        // The library changes faster than this service reads it. The gateway handles a second CHANGED in the same way.
        return RoomClosedReason.OFFLINE
    }

    private fun unchanged(header: SharedLibraryHeader) = SharedLibraryHeader {
        version = header.version
        unchanged = true
    }

    /** Checks if the visitor can still get the data that the service read at the start. */
    private inner class Access(
        private val message: ReadFriendLibraryRequest,
        private val ownerId: String,
        start: GetSharedLibraryResponse,
        private val deadline: TimeMark,
    ) {
        private val version = start.version
        private var counter = start.sharingCounter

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
                when (val read = readLibrary(ownerId, deadline)) {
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

    private suspend fun readLibrary(ownerId: String, deadline: TimeMark): LibraryRead = try {
        val response = callBackend(
            GrpcStatusCode.NOT_FOUND,
            GrpcStatusCode.RESOURCE_EXHAUSTED,
            timeLimit = -deadline.elapsedNow(),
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

    /** Returns the editions by their IDs, and the IDs that the catalog doesn't have. */
    private suspend fun readEditions(ids: List<String>): Pair<Map<String, Edition>, Set<String>> {
        val editions = ids.chunked(MAX_EDITIONS_PER_CALL).flatMap { part ->
            callBackend { catalog.getEditions(GetEditionsRequest { this.ids = part }) }.editions
        }.associateBy { it.id }
        val missing = ids.toSet() - editions.keys
        if (missing.isNotEmpty()) log.error("The catalog doesn't have the editions {}", missing)
        return editions to missing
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

    private companion object {
        private val log = LoggerFactory.getLogger(VisitServiceImpl::class.java)
    }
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
