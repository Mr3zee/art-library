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
import io.github.mr3zee.artlibrary.federation.remote.AskedWing
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemsRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemsResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedOutlineRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedOutlineResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterRequest
import io.github.mr3zee.artlibrary.library.v1.SharedItem as LibraryItem
import io.github.mr3zee.artlibrary.library.v1.SharedOutline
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

/** The longest read of one outline. */
private val READ_TIME_LIMIT = 30.seconds

/**
 * The reads of `library` at the same time, for all visits. Each one holds a connection to the database of `library`: an outline for up to 1
 * second, and the items of one page for up to 0.1 seconds. The owners need the 10 connections for their own work. The first pages also hold
 * their outline of at most 8 MB.
 */
internal const val MAX_LIBRARY_READS = 4

/** An edition can have 50 KB of names, so the editions of a complete page don't come in one message. */
private const val EDITIONS_OF_PAGE_PART = 100

/** The number of tries to get a page, when the owner changes the library during the read. */
private const val MAX_TRIES = 3

/** An administrator turned the account of the owner off. For a friend, it is the same as a pause. */
internal class OwnerIsOffException : Exception()

/** Tells if the friend can still get the data of a page. */
internal enum class SnapshotState { CURRENT, CHANGED, NO_OWNER }

/**
 * What the users of this instance show to their friends. It has the same data for a friend on this instance and on another one. The caller
 * checks the friendship. No function logs an owner, a book, or a friend (P-049). Each function that reads the library throws an
 * [OwnerIsOffException] when the account of the owner is off.
 */
internal class OwnLibraries(private val sharing: SharingService, private val catalog: CatalogService, val wings: InstanceWings) {
    private val libraryReads = Semaphore(MAX_LIBRARY_READS)

    /**
     * @property ownerName the user name
     * @property asked the part of the library that the friend asks for
     */
    class Owner(val id: Uuid, val ownerName: String, val asked: AskedWing)

    sealed interface PageRead {
        /** @property next the place after this page */
        class Open(val page: LibraryPage, val next: PagePlace) : PageRead

        /** The friend sees the version already. */
        class Unchanged(val place: PagePlace) : PageRead
        data object NoOwner : PageRead
        data object TooLarge : PageRead

        /** The version of the visit doesn't exist any more. */
        data object Changed : PageRead
    }

    /** Reads the complete outline and all editions one time, for the version and for the numbers of items. */
    suspend fun firstPage(owner: Owner, knownVersion: ByteString?): PageRead {
        repeat(MAX_TRIES) {
            val outline = when (val read = readOutline(owner)) {
                OutlineRead.NoOwner -> return PageRead.NoOwner
                OutlineRead.TooLarge -> return PageRead.TooLarge
                is OutlineRead.Open -> read.response
            }
            val measure = measure(owner, outline)
            val start = PagePlace(outline.sharingCounter, outline.version, measure.version, measure.header.itemCount, measure.editionSum)
            if (measure.version == knownVersion) return PageRead.Unchanged(start)
            val page = readPage(owner, start, measure.header)
            // Nothing of this version left the service, so a new start is possible.
            if (page != PageRead.Changed) return page
        }
        return PageRead.Changed
    }

    /**
     * Reads only the items of this page, when the owner changed nothing since the last page.
     *
     * @param beforeComparison runs before each read of the complete outline. It can fail.
     */
    suspend fun nextPage(owner: Owner, place: PagePlace, beforeComparison: () -> Unit = {}): PageRead =
        readPage(owner, place, header = null, beforeComparison)

    private suspend fun readPage(owner: Owner, start: PagePlace, header: SharedLibraryHeader?, beforeComparison: () -> Unit = {}): PageRead {
        val builder = PageBuilder(start, header)
        var tries = 0
        while (!builder.isComplete) {
            val part = findOfOwner { libraryReads.withPermit { sharing.getSharedItems(itemsAfter(owner, builder)) } }
                ?: return PageRead.NoOwner
            if (part.sharingCounter != builder.place.counter) {
                if (++tries == MAX_TRIES) return PageRead.Changed
                // The outline can be newer than these items, so the loop reads them again.
                when (val current = findCurrent(owner, builder.place, beforeComparison)) {
                    is Current.Same -> builder.continueAt(current.place)
                    is Current.Other -> return if (current.state == SnapshotState.NO_OWNER) PageRead.NoOwner else PageRead.Changed
                }
                continue
            }
            if (part.unknownItem) return PageRead.Changed
            builder.add(part) { ids -> readEditions(ids) }
        }
        val next = builder.place
        // The catalog changed: another number of items has an edition, or an edition has another content.
        if (next.sentItems > next.itemCount || next.isAtEnd && next.editionSum != 0L) return PageRead.Changed
        if (!next.isAtEnd && !builder.hasContent) return PageRead.Changed
        return PageRead.Open(builder.toPage(), next)
    }

    private fun itemsAfter(owner: Owner, builder: PageBuilder) = GetSharedItemsRequest {
        accountId = owner.id.toString()
        wing = owner.asked.ofLibrary
        knownKinds = owner.asked.knownKinds
        builder.lastReadItem?.let { afterItemId = it.toString() }
        builder.place.readsOfLastItem?.let { readsOfItem = it }
    }

    private sealed interface Current {
        class Same(val place: PagePlace) : Current
        class Other(val state: SnapshotState) : Current
    }

    /**
     * Finds the version of the visit at the current counter. The counter also changes for data that the friend can't see, so only the version
     * counts.
     */
    private suspend fun findCurrent(owner: Owner, place: PagePlace, beforeComparison: () -> Unit): Current {
        beforeComparison()
        val outline = when (val read = readOutline(owner)) {
            OutlineRead.NoOwner -> return Current.Other(SnapshotState.NO_OWNER)
            // A library that is too large now has another version too.
            OutlineRead.TooLarge -> return Current.Other(SnapshotState.CHANGED)
            is OutlineRead.Open -> read.response
        }
        // The friend doesn't see an item without an edition. So another version of `library` can be the same for the friend.
        val isSame = outline.version == place.libraryVersion || measure(owner, outline).version == place.version
        return if (isSame) Current.Same(place.copy(counter = outline.sharingCounter, libraryVersion = outline.version))
        else Current.Other(SnapshotState.CHANGED)
    }

    /**
     * Tells if the friend can still get the version of [place]. One read covers all changes before it. The loop compares again, because the
     * owner can change something during the read.
     *
     * @param beforeComparison runs before each read of the complete outline. It can fail.
     */
    suspend fun stateOf(owner: Owner, place: PagePlace, beforeComparison: () -> Unit = {}): SnapshotState {
        var current = place
        repeat(MAX_TRIES) {
            val request = GetSharingCounterRequest {
                accountId = owner.id.toString()
                wing = owner.asked.ofLibrary
            }
            val answer = findOfOwner { sharing.getSharingCounter(request) } ?: return SnapshotState.NO_OWNER
            if (answer.sharingCounter == current.counter) return SnapshotState.CURRENT
            when (val found = findCurrent(owner, current, beforeComparison)) {
                is Current.Same -> current = found.place
                is Current.Other -> return found.state
            }
        }
        return SnapshotState.CHANGED
    }

    private suspend fun measure(owner: Owner, outline: GetSharedOutlineResponse): LibraryMeasure =
        measure(outline.outline, owner.ownerName, owner.asked.shownWings(outline.outline.sharedWings)) { ids -> readEditions(ids).mapValues { (_, edition) -> edition.toShared().hash() } }

    /** Collects one page from one or more parts of the library. */
    private class PageBuilder(private val start: PagePlace, private val header: SharedLibraryHeader?) {
        private val space = ItemSpace()
        private val continuedReads = mutableListOf<SharedRead>()
        private val items = mutableListOf<SharedItem>()

        /** The next item can lie on the last one that the friend gets. */
        private var stacks = VisibleStacks(isOnShownItem = true)
        var place = start
            private set

        /**
         * The last item in the parts, also without an edition. Only [place] goes into the token: the owner can hide or delete an item without an
         * edition, and the friend must not see an effect.
         */
        var lastReadItem = start.lastItem
            private set
        val hasContent: Boolean get() = continuedReads.isNotEmpty() || items.isNotEmpty()
        var isComplete = start.isAtEnd
            private set

        /** Continues after the last item that the friend gets. The items after it can be different now. */
        fun continueAt(place: PagePlace) {
            this.place = place
            lastReadItem = place.lastItem
            stacks = VisibleStacks(isOnShownItem = true)
        }

        /** A part can have only items without an edition. Then the page needs the next part too. */
        suspend fun add(part: GetSharedItemsResponse, readEditions: suspend (List<String>) -> Map<String, Edition>) {
            if (part.items.isEmpty() && part.continuedReads.isEmpty()) {
                isComplete = true
                return
            }
            addContinued(part)
            for (items in part.items.chunked(EDITIONS_OF_PAGE_PART)) {
                val editions = readEditions(items.map { it.recordId })
                for (item in items) {
                    val hasMore = part.hasMoreReads && item === part.items.last()
                    if (!add(item, editions[item.recordId], hasMore)) return
                }
            }
            isComplete = hasContent || place.isAtEnd
        }

        private fun addContinued(part: GetSharedItemsResponse) {
            val readsBefore = place.readsOfLastItem ?: return
            continuedReads += part.continuedReads.map { it.toShared() }
            space.take(continuedReads)
            val hasMore = part.hasMoreReads && part.items.isEmpty()
            place = place.copy(readsOfLastItem = if (hasMore) readsBefore + part.continuedReads.size else null)
        }

        private fun add(item: LibraryItem, edition: Edition?, hasMoreReads: Boolean): Boolean {
            val id = Uuid.parse(item.id)
            if (edition == null) {
                lastReadItem = id
                stacks.leaveOut(item.pose.toShared())
                return true
            }
            val sharedEdition = edition.toShared()
            val shared = item.toShared(sharedEdition, stacks.show(item.pose.toShared()))
            if (!space.take(shared)) {
                isComplete = true
                return false
            }
            items += shared
            lastReadItem = id
            place = place.copy(
                lastItem = id,
                readsOfLastItem = if (hasMoreReads) item.reads.size else null,
                sentItems = place.sentItems + 1,
                editionSum = place.editionSum - sumPart(sharedEdition.hash()),
            )
            return true
        }

        fun toPage() = LibraryPage(
            version = start.version,
            header = header,
            firstItem = start.sentItems,
            continuedItem = if (continuedReads.isEmpty()) null else start.lastItem?.toString(),
            continuedReads = continuedReads,
            items = items,
            hasNext = !place.isAtEnd,
        )
    }

    private sealed interface OutlineRead {
        class Open(val response: GetSharedOutlineResponse) : OutlineRead
        data object NoOwner : OutlineRead
        data object TooLarge : OutlineRead
    }

    /**
     * Each first page and each comparison of a version starts here, so a wing that the friend doesn't see is an empty library in all of them. An empty
     * library has no later page, and the token of a page works only for its wing.
     */
    private suspend fun readOutline(owner: Owner): OutlineRead = try {
        val response = callBackend(
            GrpcStatusCode.NOT_FOUND,
            GrpcStatusCode.RESOURCE_EXHAUSTED,
            GrpcStatusCode.FAILED_PRECONDITION,
            timeLimit = READ_TIME_LIMIT,
        ) {
            val request = GetSharedOutlineRequest {
                accountId = owner.id.toString()
                wing = owner.asked.ofLibrary
                knownKinds = owner.asked.knownKinds
            }
            libraryReads.withPermit { sharing.getSharedOutline(request) }
        }
        val isShown = owner.asked.wing in owner.asked.shownWings(response.outline.sharedWings)
        OutlineRead.Open(if (isShown) response else response.withoutContent())
    } catch (e: GrpcStatusException) {
        when (e.status.statusCode) {
            GrpcStatusCode.NOT_FOUND -> OutlineRead.NoOwner
            GrpcStatusCode.RESOURCE_EXHAUSTED -> OutlineRead.TooLarge
            GrpcStatusCode.FAILED_PRECONDITION -> throw OwnerIsOffException()
            else -> throw e
        }
    }

    /** Returns `null` for the answer NOT_FOUND. */
    private suspend fun <T : Any> findOfOwner(call: suspend () -> T): T? = try {
        callBackend(GrpcStatusCode.NOT_FOUND, GrpcStatusCode.FAILED_PRECONDITION, call = call)
    } catch (e: GrpcStatusException) {
        when (e.status.statusCode) {
            GrpcStatusCode.NOT_FOUND -> null
            GrpcStatusCode.FAILED_PRECONDITION -> throw OwnerIsOffException()
            else -> throw e
        }
    }

    /**
     * Returns the editions by their IDs, without the ones that the catalog doesn't have. A log line about them would show the visit to the
     * administrator (P-049). The gateway logs them when the owner loads the library.
     */
    private suspend fun readEditions(ids: List<String>): Map<String, Edition> =
        callBackend { catalog.getEditions(GetEditionsRequest { this.ids = ids }) }.editions.associateBy { it.id }

    /** Returns `null` for an unknown item, a hidden one, and one without a cover. */
    suspend fun findCover(ownerId: Uuid, itemId: String): String? {
        val editionId = findEdition(ownerId, itemId) ?: return null
        val edition = callBackend { catalog.getEditions(GetEditionsRequest { ids = listOf(editionId) }) }.editions.singleOrNull()
        return edition?.takeIf { it.presence.hasCover }?.cover?.key
    }

    suspend fun isVisible(ownerId: Uuid, itemId: String): Boolean = findEdition(ownerId, itemId) != null

    private suspend fun findEdition(ownerId: Uuid, itemId: String): String? = findOfOwner {
        sharing.getSharedItem(GetSharedItemRequest {
            accountId = ownerId.toString()
            this.itemId = itemId
        })
    }?.recordId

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

/**
 * The answer for each wing that the friend doesn't see (P-046). It has only the name of the owner and the shared wings, as the answer of `library` for a
 * wing that the owner doesn't share. So it changes nothing. It is a second lock on the door, for the case of a wrong answer.
 */
private fun GetSharedOutlineResponse.withoutContent() = GetSharedOutlineResponse {
    val response = this@withoutContent
    outline = SharedOutline {
        ownerDisplayName = response.outline.ownerDisplayName
        sharedWings = response.outline.sharedWings
    }
    version = response.version
    sharingCounter = response.sharingCounter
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
