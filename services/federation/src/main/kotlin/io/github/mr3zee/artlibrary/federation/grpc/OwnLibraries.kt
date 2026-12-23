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
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterRequest
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.time.Duration.Companion.seconds
import kotlin.uuid.Uuid
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode

/** The longest read of one library. */
private val READ_TIME_LIMIT = 30.seconds

/**
 * The reads of complete libraries at the same time, for all visits. Each one holds a connection to the database of
 * `library` for up to 0.5 seconds, and the owners need the 10 connections for their own work. The limit also covers the
 * memory of a read that only compares the version.
 */
internal const val MAX_LIBRARY_READS = 4

private const val MAX_EDITIONS_PER_CALL = 500

/** Tells if the friend can still get the data of a [Snapshot]. */
internal enum class SnapshotState { CURRENT, CHANGED, NO_OWNER }

/**
 * What the users of this instance show to their friends. It has the same data for a friend on this instance and on another one. The caller
 * checks the friendship. No function logs an owner, a book, or a friend (P-049).
 */
internal class OwnLibraries(private val sharing: SharingService, private val catalog: CatalogService) {
    private val libraryReads = Semaphore(MAX_LIBRARY_READS)

    sealed interface Prepared {
        class Open(val room: Room, val snapshot: Snapshot) : Prepared
        data object NoOwner : Prepared
        data object TooLarge : Prepared
    }

    /** The answers of `library` and `catalog` are free after this function. Only the room stays. */
    suspend fun prepare(ownerId: Uuid, ownerName: String): Prepared {
        val shared = when (val read = readLibrary(ownerId)) {
            LibraryRead.NoOwner -> return Prepared.NoOwner
            LibraryRead.TooLarge -> return Prepared.TooLarge
            is LibraryRead.Open -> read.response
        }
        val (editions, missing) = readEditions(shared.library.items.map { it.editionId }.distinct())
        val room = buildRoom(shared, ownerName, editions, missing) ?: return Prepared.TooLarge
        return Prepared.Open(
            room,
            Snapshot(ownerId, ownerName, shared.version, room.header.version, hasMissingEditions = missing.isNotEmpty(), shared.sharingCounter),
        )
    }

    /**
     * The library at the time of the read.
     *
     * @property version the version of `library`. It covers the items without an edition too, and a friend doesn't see them.
     * @property roomVersion the version that the friend gets
     */
    inner class Snapshot internal constructor(
        private val ownerId: Uuid,
        private val ownerName: String,
        private var version: ByteString,
        private val roomVersion: ByteString,
        private val hasMissingEditions: Boolean,
        private var counter: Long,
    ) {
        /**
         * The counter also changes for data that the friend can't see, so only the version counts. One read covers all
         * changes before it. The loop compares again, because the owner can change something during the read.
         */
        suspend fun state(): SnapshotState {
            while (true) {
                val current = findInBackend { sharing.getSharingCounter(GetSharingCounterRequest { accountId = ownerId.toString() }) }
                    ?: return SnapshotState.NO_OWNER
                if (current.sharingCounter == counter) return SnapshotState.CURRENT
                when (val read = readLibrary(ownerId)) {
                    LibraryRead.NoOwner -> return SnapshotState.NO_OWNER
                    // A library that is too large now has another version too.
                    LibraryRead.TooLarge -> return SnapshotState.CHANGED
                    is LibraryRead.Open -> {
                        if (read.response.version != version && !isSameRoom()) return SnapshotState.CHANGED
                        version = read.response.version
                        counter = read.response.sharingCounter
                    }
                }
            }
        }

        private suspend fun isSameRoom(): Boolean {
            if (!hasMissingEditions) return false
            return (prepare(ownerId, ownerName) as? Prepared.Open)?.room?.header?.version == roomVersion
        }
    }

    private sealed interface LibraryRead {
        class Open(val response: GetSharedLibraryResponse) : LibraryRead
        data object NoOwner : LibraryRead
        data object TooLarge : LibraryRead
    }

    private suspend fun readLibrary(ownerId: Uuid): LibraryRead = try {
        val response = callBackend(
            GrpcStatusCode.NOT_FOUND,
            GrpcStatusCode.RESOURCE_EXHAUSTED,
            timeLimit = READ_TIME_LIMIT,
        ) {
            libraryReads.withPermit { sharing.getSharedLibrary(GetSharedLibraryRequest { accountId = ownerId.toString() }) }
        }
        LibraryRead.Open(response)
    } catch (e: GrpcStatusException) {
        when (e.status.statusCode) {
            GrpcStatusCode.NOT_FOUND -> LibraryRead.NoOwner
            GrpcStatusCode.RESOURCE_EXHAUSTED -> LibraryRead.TooLarge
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

    /** Returns `null` for an unknown item, a hidden one, and one without a cover. */
    suspend fun findCover(ownerId: Uuid, itemId: String): String? {
        val editionId = findEdition(ownerId, itemId) ?: return null
        val edition = callBackend { catalog.getEditions(GetEditionsRequest { ids = listOf(editionId) }) }.editions.singleOrNull()
        return edition?.takeIf { it.presence.hasCover }?.cover?.key
    }

    suspend fun isVisible(ownerId: Uuid, itemId: String): Boolean = findEdition(ownerId, itemId) != null

    private suspend fun findEdition(ownerId: Uuid, itemId: String): String? = findInBackend {
        sharing.getSharedItem(GetSharedItemRequest {
            accountId = ownerId.toString()
            this.itemId = itemId
        })
    }?.editionId

    /** @param onMissing the catalog has no image for the key */
    fun readCover(key: String, size: SharedCoverSize, onMissing: () -> Nothing): Flow<ReadCoverResponse> =
        catalog.readCover(ReadCoverRequest {
            coverKey = key
            this.size = size.toCatalog()
        }).catch { e ->
            if (e !is GrpcStatusException) throw e
            if (e.status.statusCode == GrpcStatusCode.NOT_FOUND) onMissing()
            throw backendFailure(e)
        }
}

private fun SharedCoverSize.toCatalog(): CoverSize = when (this) {
    SharedCoverSize.SMALL -> CoverSize.SMALL
    SharedCoverSize.MEDIUM -> CoverSize.MEDIUM
    SharedCoverSize.LARGE, SharedCoverSize.UNSPECIFIED, is SharedCoverSize.UNRECOGNIZED -> CoverSize.LARGE
}

internal fun CoverHeader.toShared() = SharedCoverHeader {
    totalBytes = this@toShared.totalBytes
    width = this@toShared.width
    height = this@toShared.height
    fallback = this@toShared.fallback
}

/** The answer when the friend sees the [version] already. */
internal fun unchangedHeader(version: ByteString) = SharedLibraryHeader {
    this.version = version
    unchanged = true
}
