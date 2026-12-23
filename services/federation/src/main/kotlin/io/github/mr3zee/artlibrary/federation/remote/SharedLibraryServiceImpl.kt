package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.common.federation.FederationException
import io.github.mr3zee.artlibrary.common.federation.RateLimiter
import io.github.mr3zee.artlibrary.common.federation.VerifiedCaller
import io.github.mr3zee.artlibrary.federation.grpc.OwnLibraries
import io.github.mr3zee.artlibrary.federation.grpc.Room
import io.github.mr3zee.artlibrary.federation.grpc.SnapshotState
import io.github.mr3zee.artlibrary.federation.grpc.VERSION_BYTES
import io.github.mr3zee.artlibrary.federation.grpc.VisitMemory
import io.github.mr3zee.artlibrary.federation.grpc.split
import io.github.mr3zee.artlibrary.federation.grpc.toShared
import io.github.mr3zee.artlibrary.federation.grpc.unchangedHeader
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverResponse
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryService
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.time.Duration.Companion.minutes
import kotlin.uuid.Uuid
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.flow
import kotlinx.io.bytestring.ByteString

/** The number of tries to get a room that is still current when the first message leaves. */
private const val MAX_TRIES = 3

/**
 * The limits for the reads of one friendship. A shared window of all friends would show a friend that another one visits.
 *
 * @param nanoTime the time since any fixed moment
 */
internal class ReadLimits(nanoTime: () -> Long = System::nanoTime) {
    /** The owner and the friend. The ID of a friendship isn't enough, because another instance selects it. */
    data class Friendship(val ownerId: Uuid, val domain: FederationDomain, val readerUserName: String)

    private val complete = RateLimiter<Friendship>(COMPLETE_READS, 10.minutes, nanoTime = nanoTime)
    private val unchanged = RateLimiter<Friendship>(UNCHANGED_READS, 10.minutes, nanoTime = nanoTime)
    private val covers = RateLimiter<Friendship>(COVERS, 1.minutes, nanoTime = nanoTime)

    /** Counts a read before its work. With a known version, it counts as one with the answer `unchanged` at first. */
    fun countRead(friendship: Friendship, hasKnownVersion: Boolean) = check(if (hasKnownVersion) unchanged else complete, friendship)

    /**
     * The library has another version than the known one. A refused read stays in the count of the other limit, because its work is done.
     */
    fun changeToComplete(friendship: Friendship) {
        check(complete, friendship)
        unchanged.giveBack(friendship)
    }

    fun countCover(friendship: Friendship) = check(covers, friendship)

    private fun check(limiter: RateLimiter<Friendship>, friendship: Friendship) {
        limiter.tryAcquire(friendship)?.let { throw FederationException(FederationError.RATE_LIMITED, retryAfter = it) }
    }

    companion object {
        const val COMPLETE_READS = 30
        const val UNCHANGED_READS = 120

        /** Half of the calls that one instance has. */
        const val COVERS = 300
    }
}

/**
 * The libraries of this instance for the friends on other instances. Each answer depends on the friendship that [messages] finds, and never on a
 * name of an owner in the request. No function stores or logs a read (P-049).
 *
 * @param memory for the rooms that wait for a slow reader. One registrable domain has only a share.
 */
internal class SharedLibraryServiceImpl(
    private val messages: ReceivedMessages,
    private val libraries: OwnLibraries,
    private val memory: VisitMemory,
    private val limits: ReadLimits = ReadLimits(),
) : SharedLibraryService {
    /** The memory of all rooms that are on their way. */
    val heldMemoryMib: Int get() = memory.usedMib

    override fun readSharedLibrary(message: ReadSharedLibraryRequest): Flow<ReadSharedLibraryResponse> =
        readLibrary(VerifiedCaller.current().toCaller(), message)

    override fun readSharedCover(message: ReadSharedCoverRequest): Flow<ReadSharedCoverResponse> =
        readCover(VerifiedCaller.current().toCaller(), message)

    /** Checks the friendship for each message again. */
    private inner class Reader(private val caller: Caller, private val friendshipId: ByteString, private val userName: String) {
        suspend fun authorize(): AllowedRead = messages.authorizeRead(caller, friendshipId, userName)

        /** Fails when the friendship ended, or when its ID now belongs to another owner. */
        suspend fun checkAgain(owner: AllowedRead) {
            if (authorize().ownerId != owner.ownerId) throw FederationException(FederationError.NOT_FRIENDS)
        }

        fun friendshipWith(owner: AllowedRead) = ReadLimits.Friendship(owner.ownerId, caller.domain, userName)
    }

    fun readLibrary(caller: Caller, message: ReadSharedLibraryRequest): Flow<ReadSharedLibraryResponse> = flow {
        val reader = Reader(caller, message.friendshipId, message.readerUserName)
        val owner = reader.authorize()
        val knownVersion = if (message.presence.hasKnownVersion) message.knownVersion.takeIf { it.size == VERSION_BYTES } else null
        limits.countRead(reader.friendshipWith(owner), hasKnownVersion = knownVersion != null)
        var isCounted = knownVersion == null
        repeat(MAX_TRIES) {
            val isComplete = memory.reserve(caller.domain.registrable) { reservation ->
                val prepared = when (val prepared = libraries.prepare(owner.ownerId, owner.ownerName)) {
                    OwnLibraries.Prepared.NoOwner -> throw FederationException(FederationError.NOT_FRIENDS)
                    OwnLibraries.Prepared.TooLarge -> throw FederationException(FederationError.LIBRARY_TOO_LARGE)
                    is OwnLibraries.Prepared.Open -> prepared
                }
                val room = prepared.room
                val isUnchanged = room.header.version == knownVersion
                if (!isUnchanged && !isCounted) {
                    limits.changeToComplete(reader.friendshipWith(owner))
                    isCounted = true
                }
                reservation.resizeTo(room.memoryBytes)
                sendRoom(room, isUnchanged) {
                    reader.checkAgain(owner)
                    prepared.snapshot.state()
                }
            }
            if (isComplete) return@flow
        }
        // The library changes faster than this service reads it.
        throw FederationException(FederationError.ABORTED)
    }

    /**
     * Returns `false` when the library changed before the first message, so a new try is possible.
     *
     * @param check runs before each message and before the end. It fails when the friendship isn't active any more.
     */
    private suspend fun FlowCollector<ReadSharedLibraryResponse>.sendRoom(
        room: Room,
        isUnchanged: Boolean,
        check: suspend () -> SnapshotState,
    ): Boolean {
        suspend fun checkOrAbort() = when (check()) {
            SnapshotState.CURRENT -> Unit
            SnapshotState.CHANGED -> throw FederationException(FederationError.ABORTED)
            SnapshotState.NO_OWNER -> throw FederationException(FederationError.NOT_FRIENDS)
        }

        val batches = if (isUnchanged) emptyList() else room.batches.flatMap { it.split() }
        when (check()) {
            SnapshotState.CURRENT -> Unit
            SnapshotState.CHANGED -> return false
            SnapshotState.NO_OWNER -> throw FederationException(FederationError.NOT_FRIENDS)
        }
        val header = if (isUnchanged) unchangedHeader(room.header.version) else room.header
        emit(ReadSharedLibraryResponse { part = ReadSharedLibraryResponse.Part.Header(header) })
        for (batch in batches) {
            checkOrAbort()
            emit(ReadSharedLibraryResponse { part = ReadSharedLibraryResponse.Part.Batch(batch) })
        }
        checkOrAbort()
        return true
    }

    fun readCover(caller: Caller, message: ReadSharedCoverRequest): Flow<ReadSharedCoverResponse> = flow {
        val reader = Reader(caller, message.friendshipId, message.readerUserName)
        val owner = reader.authorize()
        limits.countCover(reader.friendshipWith(owner))
        val key = libraries.findCover(owner.ownerId, message.itemId) ?: noCover()
        val size = if (message.presence.hasSize) message.size else SharedCoverSize.LARGE
        libraries.readCover(key, size, ::noCover).collect { answer ->
            reader.checkAgain(owner)
            val isVisible = libraries.isVisible(owner.ownerId, message.itemId)
            val part = when (val part = answer.part) {
                is ReadCoverResponse.Part.Header -> {
                    if (!isVisible) noCover()
                    ReadSharedCoverResponse.Part.Header(part.value.toShared())
                }

                is ReadCoverResponse.Part.Chunk -> {
                    if (!isVisible) throw FederationException(FederationError.ABORTED)
                    ReadSharedCoverResponse.Part.Chunk(part.value)
                }

                null -> return@collect
            }
            emit(ReadSharedCoverResponse { this.part = part })
        }
    }

    /** The same for an unknown or hidden item, and an item without a cover. */
    private fun noCover(): Nothing = throw FederationException(FederationError.NO_COVER)
}
