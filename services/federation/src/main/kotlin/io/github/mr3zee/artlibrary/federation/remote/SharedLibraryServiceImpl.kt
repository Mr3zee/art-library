package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.common.federation.CallKind
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.common.federation.FederationException
import io.github.mr3zee.artlibrary.common.federation.RateLimiter
import io.github.mr3zee.artlibrary.common.federation.VerifiedCaller
import io.github.mr3zee.artlibrary.federation.grpc.OwnLibraries
import io.github.mr3zee.artlibrary.federation.grpc.LibraryPage
import io.github.mr3zee.artlibrary.federation.grpc.OwnerIsOffException
import io.github.mr3zee.artlibrary.federation.grpc.PagePlace
import io.github.mr3zee.artlibrary.federation.grpc.PageTokens
import io.github.mr3zee.artlibrary.federation.grpc.SnapshotState
import io.github.mr3zee.artlibrary.federation.grpc.VERSION_BYTES
import io.github.mr3zee.artlibrary.federation.grpc.VisitMemory
import io.github.mr3zee.artlibrary.federation.grpc.toShared
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverResponse
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryService
import io.github.mr3zee.artlibrary.federation.v1.SharedPageStart
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.uuid.Uuid
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.io.bytestring.ByteString
import kotlinx.io.bytestring.toHexString

/** The time to send one page. A reader that is slower loses the page and its memory. */
internal val SEND_TIME_LIMIT = 10.seconds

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
    private val pages = RateLimiter<Friendship>(PAGES, 10.minutes, nanoTime = nanoTime)
    private val comparisons = RateLimiter<Friendship>(COMPARISONS, 10.minutes, nanoTime = nanoTime)
    private val covers = RateLimiter<Friendship>(COVERS, 1.minutes, nanoTime = nanoTime)

    /** Counts a page after the first one. */
    fun countPage(friendship: Friendship) = check(pages, friendship)

    /**
     * Counts a read of the complete outline for a later page. Only a change of the owner needs one. Without this limit, a friend can keep an old
     * token and get as many expensive reads as pages.
     */
    fun countComparison(friendship: Friendship) = check(comparisons, friendship)

    /** Counts the first page before its work. With a known version, it counts as one with the answer `unchanged` at first. */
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

        /** The largest library has at least 400 pages. */
        const val PAGES = 1_200

        /** The same work as the first pages. */
        const val COMPARISONS = COMPLETE_READS

        /** Half of the calls that one instance has. */
        const val COVERS = 300
    }
}

/**
 * The libraries of this instance for the friends on other instances. Each answer depends on the friendship that [messages] finds, and never on a
 * name of an owner in the request. No function stores or logs a read (P-049).
 *
 * @param memory for the pages that wait for a slow reader. One registrable domain has only a share.
 */
internal class SharedLibraryServiceImpl(
    private val messages: ReceivedMessages,
    private val libraries: OwnLibraries,
    private val memory: VisitMemory,
    private val tokens: PageTokens,
    private val limits: ReadLimits = ReadLimits(),
    private val sendTimeLimit: Duration = SEND_TIME_LIMIT,
) : SharedLibraryService {
    /** The memory of all pages that are on their way. */
    val heldMemoryMib: Int get() = memory.usedMib

    override fun readSharedLibrary(message: ReadSharedLibraryRequest): Flow<ReadSharedLibraryResponse> =
        readLibrary(VerifiedCaller.current().toCaller(), message)

    override fun readSharedCover(message: ReadSharedCoverRequest): Flow<ReadSharedCoverResponse> =
        readCover(VerifiedCaller.current().toCaller(), message)

    /** Checks the friendship for each page again. */
    private inner class Reader(
        private val caller: Caller,
        private val friendshipId: ByteString,
        private val userName: String,
        private val call: CallKind,
    ) {
        suspend fun authorize(): AllowedRead = messages.authorizeRead(caller, friendshipId, userName, call)

        /** Fails when the friendship ended, or when its ID now belongs to another owner. */
        suspend fun checkAgain(owner: AllowedRead) {
            if (authorize().ownerId != owner.ownerId) throw FederationException(FederationError.NOT_FRIENDS)
        }

        fun friendshipWith(owner: AllowedRead) = ReadLimits.Friendship(owner.ownerId, caller.domain, userName)

        /** A token works only for the same friendship, owner, reader, and wing. */
        fun visitTo(owner: AllowedRead, asked: AskedWing) =
            listOf("other instance", "${owner.ownerId}", caller.domain.toString(), userName, friendshipId.toHexString(), "${asked.wing.number}")
    }

    /** The administrator can turn the owner off after the check of the friendship. */
    private fun <T> pausedWhenOff(send: suspend FlowCollector<T>.() -> Unit): Flow<T> = flow {
        try {
            send()
        } catch (_: OwnerIsOffException) {
            throw FederationException(FederationError.FRIENDSHIP_PAUSED)
        }
    }

    fun readLibrary(caller: Caller, message: ReadSharedLibraryRequest): Flow<ReadSharedLibraryResponse> = pausedWhenOff {
        val reader = Reader(caller, message.friendshipId, message.readerUserName, CallKind.LIBRARY)
        // The token has no effect before this check. So a caller without a friendship gets the same answer with each token.
        val allowed = reader.authorize()
        val friendship = reader.friendshipWith(allowed)
        val asked = AskedWing(message.wing, message.features, libraries.wings.open)
        val visit = reader.visitTo(allowed, asked)
        val owner = OwnLibraries.Owner(allowed.ownerId, allowed.ownerName, asked)
        val knownVersion = if (message.presence.hasKnownVersion) message.knownVersion.takeIf { it.size == VERSION_BYTES } else null
        val place = if (message.presence.hasPageToken) {
            limits.countPage(friendship)
            tokens.open(message.pageToken, visit)?.let(PagePlace::parse) ?: throw FederationException(FederationError.ABORTED)
        } else {
            limits.countRead(friendship, hasKnownVersion = knownVersion != null)
            null
        }
        memory.reserve(caller.domain.registrable) { reservation ->
            // The limit for first pages counts the comparisons of a first page.
            val beforeComparison = { if (place != null) limits.countComparison(friendship) }
            val read = if (place != null) libraries.nextPage(owner, place, beforeComparison) else libraries.firstPage(owner, knownVersion)
            if (place == null && knownVersion != null && read is OwnLibraries.PageRead.Open) limits.changeToComplete(friendship)
            suspend fun checkAgain(place: PagePlace) {
                reader.checkAgain(allowed)
                when (libraries.stateOf(owner, place, beforeComparison)) {
                    SnapshotState.CURRENT -> Unit
                    SnapshotState.CHANGED -> throw FederationException(FederationError.ABORTED)
                    SnapshotState.NO_OWNER -> throw FederationException(FederationError.NOT_FRIENDS)
                }
            }
            when (read) {
                OwnLibraries.PageRead.NoOwner -> throw FederationException(FederationError.NOT_FRIENDS)
                OwnLibraries.PageRead.TooLarge -> throw FederationException(FederationError.LIBRARY_TOO_LARGE)
                OwnLibraries.PageRead.Changed -> throw FederationException(FederationError.ABORTED)
                is OwnLibraries.PageRead.Unchanged -> {
                    checkAgain(read.place)
                    emit(startMessage(SharedPageStart {
                        version = read.place.version
                        unchanged = true
                        wing = asked.wing
                    }))
                    checkAgain(read.place)
                }

                is OwnLibraries.PageRead.Open -> {
                    reservation.resizeTo(read.page.memoryBytes)
                    checkAgain(read.next)
                    val token = if (read.page.hasNext) tokens.seal(read.next.toBytes(), visit) else null
                    // A reader can hold this page only for a short time. Nothing else would stop a reader that stops reading.
                    withTimeoutOrNull(sendTimeLimit) { sendPage(read.page, token, asked) } ?: throw FederationException(FederationError.ABORTED)
                    // The page is only complete with the signature after this check.
                    checkAgain(read.next)
                }
            }
        }
    }

    private suspend fun FlowCollector<ReadSharedLibraryResponse>.sendPage(page: LibraryPage, token: ByteString?, asked: AskedWing) {
        emit(startMessage(SharedPageStart {
            version = page.version
            page.header?.let { library = it }
            firstItem = page.firstItem
            token?.let { nextPageToken = it }
            wing = asked.wing
        }))
        for (batch in page.batches()) emit(ReadSharedLibraryResponse { part = ReadSharedLibraryResponse.Part.Batch(batch) })
    }

    private fun startMessage(start: SharedPageStart) = ReadSharedLibraryResponse { part = ReadSharedLibraryResponse.Part.Start(start) }

    fun readCover(caller: Caller, message: ReadSharedCoverRequest): Flow<ReadSharedCoverResponse> = pausedWhenOff {
        val reader = Reader(caller, message.friendshipId, message.readerUserName, CallKind.COVER)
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
