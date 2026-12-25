package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.FederationReason
import io.github.mr3zee.artlibrary.federation.friends.AccountDirectory
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.federation.friends.FriendStore
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState
import io.github.mr3zee.artlibrary.federation.friends.VisitMark
import io.github.mr3zee.artlibrary.federation.friends.isPausedByKey
import io.github.mr3zee.artlibrary.federation.grpc.InstanceWings
import io.github.mr3zee.artlibrary.federation.grpc.Places
import io.github.mr3zee.artlibrary.federation.instance.Instance
import io.github.mr3zee.artlibrary.federation.lockAccounts
import io.github.mr3zee.artlibrary.federation.nowInMicros
import io.github.mr3zee.artlibrary.federation.peers.PeerStore
import io.github.mr3zee.artlibrary.federation.shareDomains
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.Wing
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.uuid.Uuid
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.status

/** The longest time for one place of an instance. A visitor waits for the answer in this time too. */
private val MAX_WAIT = 10.seconds
private const val MAX_TRIES = 2

/** The other instance allows 4 libraries at the same time, and more covers. */
private const val LIBRARIES_OF_OWNER = 4
private const val COVERS_OF_OWNER = 8

/** @property owner the address of the friend, with a domain */
internal class RemoteFriend(
    val recordId: Uuid,
    val owner: FriendAddress,
    val displayName: String,
    val mark: VisitMark?,
    val friendshipId: Uuid,
    val destination: Destination,
)

/**
 * The visits to friends on other instances. The other instance can be hostile, and its answer has no effect before its signature and all values are
 * valid. Nothing of an answer is stored except the display name and the mark of the friend. No function logs a visit or changes what the
 * administrator sees about the other instance (P-049).
 *
 * @param loadAfterFailure loads the document of an instance again, with a limit. It makes no new error for the administrator.
 */
internal class RemoteVisits(
    private val database: ServiceDatabase,
    private val accounts: AccountDirectory,
    private val instance: Instance,
    private val wings: InstanceWings,
    private val calls: InstanceCalls,
    private val clock: Clock,
    private val loadAfterFailure: suspend (FederationDomain) -> Unit,
) {
    private val libraryPlaces = Places(LIBRARIES_OF_OWNER, MAX_WAIT, ::busy)
    private val coverPlaces = Places(COVERS_OF_OWNER, MAX_WAIT, ::busy)

    private fun busy(): Nothing = throw CallFailure(isSigned = false, GrpcStatusCode.RESOURCE_EXHAUSTED)

    sealed interface Access {
        class Open(val friend: RemoteFriend) : Access
        class Closed(val reason: RoomClosedReason) : Access
    }

    /** Checks the own record and the own rules. It makes no call, so it also runs before each answer to the visitor. */
    suspend fun access(accountId: Uuid, friendId: Uuid): Access = database.query {
        val record = FriendStore.liveById(accountId, friendId, clock.nowInMicros())
        val domain = record?.friend?.domain?.let(FederationDomain::parse)
        if (record?.state != FriendshipState.ACTIVE || domain == null) return@query Access.Closed(RoomClosedReason.NOT_FRIENDS)
        val peer = PeerStore.get(domain)
        val isPaused = !instance.allowsContact(accountId, domain.toString()) || record.isPausedByKey(peer?.keys?.current)
        if (isPaused) return@query Access.Closed(RoomClosedReason.PAUSED)
        val key = record.key
        // During a recheck, and without an endpoint that has a proof, no call goes out.
        if (key != null && peer?.keys?.candidate != null) return@query Access.Closed(RoomClosedReason.CHECKING_KEY)
        if (key == null || peer == null || peer.holdsMessages) return@query Access.Closed(RoomClosedReason.OFFLINE)
        val destination = Destination(domain, peer.endpoints, key)
        Access.Open(RemoteFriend(record.id, record.friend, checkNotNull(record.displayName), record.mark, record.friendshipId, destination))
    }

    sealed interface Visit {
        class Open(val friend: RemoteFriend, val page: RemotePage) : Visit
        class Closed(val reason: RoomClosedReason) : Visit
    }

    /**
     * Reads one page.
     *
     * @param wing the wing in the request of the visitor. With one that this instance doesn't have, the features of the request don't name it, so the other
     *   instance gives the answer for a wing that nobody shows.
     * @param place the place after the page before, or `null` for the first page
     * @param timeLimit for all tries together
     */
    suspend fun read(accountId: Uuid, friendId: Uuid, wing: Wing, place: RemotePlace?, knownVersion: ByteString?, timeLimit: Duration): Visit {
        val ownFeatures = ownFeatures(wings.open)
        val asked = AskedWing(wing, ownFeatures)
        val answer = call(accountId, friendId, timeLimit, libraryPlaces, marksFriend = true, isFirst = place == null) { friend, reader ->
            val request = ReadSharedLibraryRequest {
                friendshipId = ByteString(friend.friendshipId.toByteArray())
                readerUserName = reader
                if (place != null) pageToken = place.token else knownVersion?.let { this.knownVersion = it }
                this.wing = wing
                features = ownFeatures
            }
            calls.readSharedLibrary(friend.destination, request) { readRemotePage(it, asked, place, knownVersion, friend.owner.userName) }
        }
        return when (answer) {
            is Answer.Valid -> if (answer.value == RemotePage.TooLarge) Visit.Closed(RoomClosedReason.TOO_LARGE) else Visit.Open(answer.friend, answer.value)
            is Answer.NoAccess -> Visit.Closed(answer.reason)
            is Answer.Failed -> Visit.Closed(reasonOf(answer.failure))
        }
    }

    sealed interface CoverVisit {
        class Open(val cover: RemoteCover) : CoverVisit
        data object NoCover : CoverVisit
        data object Paused : CoverVisit
        data object Offline : CoverVisit
    }

    suspend fun readCover(accountId: Uuid, friendId: Uuid, itemId: String, size: SharedCoverSize, timeLimit: Duration): CoverVisit {
        // The text comes from the visitor. Only an ID goes to the other instance.
        if (!isSharedId(itemId)) return CoverVisit.NoCover
        val answer = call(accountId, friendId, timeLimit, coverPlaces, marksFriend = false) { friend, reader ->
            val request = ReadSharedCoverRequest {
                friendshipId = ByteString(friend.friendshipId.toByteArray())
                readerUserName = reader
                this.itemId = itemId
                this.size = size
            }
            calls.readSharedCover(friend.destination, request) { readRemoteCover(it, size) }
        }
        val reason = when (answer) {
            is Answer.Valid -> return CoverVisit.Open(answer.value)
            is Answer.NoAccess -> answer.reason
            is Answer.Failed -> reasonOf(answer.failure)
        }
        return when (reason) {
            RoomClosedReason.NOT_FRIENDS -> CoverVisit.NoCover
            RoomClosedReason.PAUSED -> CoverVisit.Paused
            else -> CoverVisit.Offline
        }
    }

    private sealed interface Answer<out T> {
        class Valid<T>(val friend: RemoteFriend, val value: T) : Answer<T>
        class NoAccess(val reason: RoomClosedReason) : Answer<Nothing>

        /** @property failure `null` for an answer with a wrong structure, and after the time limit */
        class Failed(val failure: CallFailure?) : Answer<Nothing>
    }

    /**
     * Reads one more time after a failure that can be over. The access can change between the two tries, for example with a new key.
     *
     * @param isFirst the read isn't a later page of a visit. A later page never works after ABORTED.
     */
    private suspend fun <T : Any> call(
        accountId: Uuid,
        friendId: Uuid,
        timeLimit: Duration,
        places: Places,
        marksFriend: Boolean,
        isFirst: Boolean = true,
        read: suspend (friend: RemoteFriend, reader: String) -> T?,
    ): Answer<T> = withTimeoutOrNull(timeLimit) {
        var tries = 0
        while (true) {
            val friend = when (val access = access(accountId, friendId)) {
                is Access.Closed -> return@withTimeoutOrNull Answer.NoAccess(access.reason)
                is Access.Open -> access.friend
            }
            val reader = accounts.byId(accountId)?.takeIf { it.isActive }?.userName ?: return@withTimeoutOrNull Answer.NoAccess(RoomClosedReason.NOT_FRIENDS)
            try {
                val value = places.withPlaceOf(friend.destination.domain.registrable) { read(friend, reader) }
                return@withTimeoutOrNull if (value == null) Answer.Failed(null) else Answer.Valid(friend, value)
            } catch (e: CallFailure) {
                currentCoroutineContext().ensureActive()
                if (marksFriend) markOf(e)?.let { setMark(accountId, friend, reader, it) }
                if (++tries == MAX_TRIES || !e.canBeOver() || e.isChange && !isFirst) return@withTimeoutOrNull Answer.Failed(e)
                if (!e.isSigned) loadAfterFailure(friend.destination.domain)
                // The other instance loads the keys of this one after its first answer.
                delay(if (e.code == GrpcStatusCode.UNAUTHENTICATED) 2.seconds else 200.milliseconds)
            }
        }
        @Suppress("UNREACHABLE_CODE")
        Answer.Failed(null)
    } ?: Answer.Failed(null)

    /**
     * A signed answer is final, except for a change during the read and a failure of the other instance. Without a signature, a new try doesn't
     * help when a limit of this instance ended the read.
     */
    private fun CallFailure.canBeOver(): Boolean = if (isSigned) code in RETRIED else code != GrpcStatusCode.RESOURCE_EXHAUSTED

    private val CallFailure.isChange: Boolean get() = isSigned && code == GrpcStatusCode.ABORTED

    private fun reasonOf(failure: CallFailure?): RoomClosedReason = when {
        failure == null || !failure.isSigned -> RoomClosedReason.OFFLINE
        failure.reason == FederationReason.INSTANCE_NOT_ALLOWED -> RoomClosedReason.PAUSED
        failure.reason == FederationReason.LIBRARY_TOO_LARGE -> RoomClosedReason.TOO_LARGE
        // An unknown reason has the meaning of the status.
        failure.code == GrpcStatusCode.NOT_FOUND -> RoomClosedReason.NOT_FRIENDS
        failure.code == GrpcStatusCode.FAILED_PRECONDITION -> RoomClosedReason.PAUSED
        failure.code == GrpcStatusCode.UNIMPLEMENTED -> RoomClosedReason.INCOMPATIBLE
        failure.isChange -> RoomClosedReason.CHANGED
        else -> RoomClosedReason.OFFLINE
    }

    private fun markOf(failure: CallFailure): VisitMark? = when (reasonOf(failure)) {
        RoomClosedReason.NOT_FRIENDS -> VisitMark.NOT_AVAILABLE
        RoomClosedReason.PAUSED -> VisitMark.PAUSED
        else -> null
    }

    /** The visit had success. Without a change, it writes nothing. */
    suspend fun finish(accountId: Uuid, friend: RemoteFriend, displayName: String?) {
        if (friend.mark == null && (displayName == null || displayName == friend.displayName)) return
        val reader = accounts.byId(accountId)?.takeIf { it.isActive }?.userName ?: return
        change(accountId, friend, reader) {
            if (friend.mark != null) FriendStore.setMark(friend.recordId, null)
            if (displayName != null) FriendStore.updateDisplayName(friend.recordId, displayName)
        }
    }

    /** The mark changes only the card of the friend. Only a signed `EndFriendship` ends the friendship. */
    private suspend fun setMark(accountId: Uuid, friend: RemoteFriend, reader: String, mark: VisitMark) {
        if (friend.mark != mark) change(accountId, friend, reader) { FriendStore.setMark(friend.recordId, mark) }
    }

    /** Changes the record only when it is still the friendship of the visit. */
    private suspend fun change(accountId: Uuid, friend: RemoteFriend, reader: String, change: () -> Unit) = database.write {
        lockAccounts(setOf(reader))
        shareDomains(setOf(friend.destination.domain.toString()))
        val record = FriendStore.liveById(accountId, friend.recordId, clock.nowInMicros())
        if (record?.state == FriendshipState.ACTIVE && record.friendshipId == friend.friendshipId) change()
    }

    private companion object {
        val RETRIED = setOf(GrpcStatusCode.ABORTED, GrpcStatusCode.UNAVAILABLE, GrpcStatusCode.INTERNAL, GrpcStatusCode.UNAUTHENTICATED)
    }
}
