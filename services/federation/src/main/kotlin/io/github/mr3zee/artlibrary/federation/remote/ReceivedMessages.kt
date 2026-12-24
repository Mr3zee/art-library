package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.cleanName
import io.github.mr3zee.artlibrary.common.federation.CallKind
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.common.federation.FederationException
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.common.federation.RateLimiter
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.federation.EqualTime
import io.github.mr3zee.artlibrary.federation.friends.AccountDirectory
import io.github.mr3zee.artlibrary.federation.friends.ConfirmResult
import io.github.mr3zee.artlibrary.federation.friends.EndResult
import io.github.mr3zee.artlibrary.federation.friends.FriendRequest
import io.github.mr3zee.artlibrary.federation.friends.FriendStore
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState
import io.github.mr3zee.artlibrary.federation.friends.InviteCodes
import io.github.mr3zee.artlibrary.federation.friends.LocalAccount
import io.github.mr3zee.artlibrary.federation.friends.ReadResult
import io.github.mr3zee.artlibrary.federation.friends.Recipient
import io.github.mr3zee.artlibrary.federation.friends.isPausedByKey
import io.github.mr3zee.artlibrary.federation.friends.nobody
import io.github.mr3zee.artlibrary.federation.friends.receive
import io.github.mr3zee.artlibrary.federation.friends.receiveConfirm
import io.github.mr3zee.artlibrary.federation.friends.receiveEnd
import io.github.mr3zee.artlibrary.federation.friends.receiveRead
import io.github.mr3zee.artlibrary.federation.friends.rowsToStore
import io.github.mr3zee.artlibrary.federation.grpc.Places
import io.github.mr3zee.artlibrary.federation.instance.Instance
import io.github.mr3zee.artlibrary.federation.lockAccounts
import io.github.mr3zee.artlibrary.federation.nowInMicros
import io.github.mr3zee.artlibrary.federation.peers.KnownPeers
import io.github.mr3zee.artlibrary.federation.peers.PeerStore
import io.github.mr3zee.artlibrary.federation.shareDomains
import io.github.mr3zee.artlibrary.federation.v1.ConfirmFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.ConfirmFriendshipResponse
import io.github.mr3zee.artlibrary.federation.v1.EndFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.RequestFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import java.util.concurrent.ConcurrentHashMap
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant
import kotlin.time.TimeSource
import kotlin.uuid.Uuid
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import kotlinx.io.bytestring.ByteString
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.slf4j.LoggerFactory

/** The messages of one registrable domain that wait at the same time, of the 10,000 places for all domains. */
internal const val INBOX_PLACES_OF_OWNER = 1_000

/** The instance that signed a message. */
internal data class Caller(val domain: FederationDomain, val key: InstancePublicKey)

/** A read that the friendship allows. */
internal class AllowedRead(val ownerId: Uuid, val ownerName: String)

/**
 * The messages from other instances. The signature is valid, and the administrator allows the instance.
 *
 * No answer and no time of an answer tells whether a user exists (P-046):
 * - The answer to a request comes before the lookup of the user.
 * - The lookup and all transactions after it have one common time, [EqualTime]. Each waiting message has its own one, because their sum
 *   grows with the number of messages that the other instance sends.
 * - A call has no statement between two fixed times, because the time of this statement depends on the work before it ([handleNext]).
 * - A call that needs the waiting messages of a sender waits for the end of this time ([turns]), not only for the end of the work.
 * - The limits of the inbox count the messages of the sender and of all senders, and they come first. So an answer above them is the same for
 *   each recipient, and it has the common time too.
 * - The statements are the same for a user without a record and for no user. So when this time isn't enough, only a small difference stays.
 */
internal class ReceivedMessages(
    private val database: ServiceDatabase,
    private val accounts: AccountDirectory,
    private val instance: Instance,
    private val peers: KnownPeers,
    private val clock: Clock,
    private val inEqualTime: EqualTime = EqualTime(),
    private val inboxPlacesOfOwner: Int = INBOX_PLACES_OF_OWNER,
    /** The inbox has a new message. */
    private val onReceived: () -> Unit,
    /** The outbox has a new message. */
    private val onNewMessage: () -> Unit,
) {
    private val ownDomain = checkNotNull(instance.domain)
    private val requestsOfOwner = RateLimiter<String>(MESSAGES_OF_OWNER, 1.hours, nanoTime = ::nanoTime)
    private val endsOfStranger = RateLimiter<String>(MESSAGES_OF_OWNER, 1.hours, nanoTime = ::nanoTime)
    private val markersOfOwner = RateLimiter<String>(MESSAGES_OF_OWNER, 1.hours, nanoTime = ::nanoTime)

    /** One call or job at a time handles the messages of one sender. The turn ends with the fixed time of the last message. */
    private val turns = Places(perKey = 1, maxWait = CallKind.entries.minOf { it.turnWait }) { throw FederationException(FederationError.RATE_LIMITED) }

    /** The senders whose messages the job skipped, because a call had their turn. */
    private val skipped: MutableSet<String> = ConcurrentHashMap.newKeySet()

    private fun nanoTime(): Long = (clock.now() - Instant.fromEpochSeconds(0)).inWholeNanoseconds

    /** `RequestFriendship`. The result comes later, from [handleInbox]. */
    suspend fun request(caller: Caller, message: RequestFriendshipRequest) {
        val name = displayNameOf(message.senderDisplayName)
        val proof = if (message.presence.hasInviteProof) message.inviteProof.toByteArray() else null
        if (proof != null && proof.size != PROOF_BYTES) invalidArgument()
        val received = InboxMessage(
            pair = pairOf(caller, message.senderUserName, message.recipientUserName),
            kind = InboxKind.REQUEST,
            friendshipId = message.friendshipId.toId(),
            displayName = name,
            inviteProof = proof,
            key = caller.key,
            receivedAt = clock.nowInMicros(),
        )
        requestsOfOwner.tryAcquire(caller.domain.registrable)?.let { throw FederationException(FederationError.RATE_LIMITED, it) }
        val isStranger = !peers.isKnown(caller.domain)
        // This transaction can wait for the one that handles an earlier message, because both change the row of the instance.
        inEqualTime {
            // The other instance can cancel its call at any time, and the copy of the peers must still follow the database.
            withContext(NonCancellable) {
                database.write {
                    requirePlaceInInbox(caller)
                    if (isStranger) countStranger(caller, received.receivedAt)
                    // The key must be in the database before a record needs it.
                    PeerStore.addIfAbsent(peers.strangers.toPeer(caller.domain, received.receivedAt))
                    PeerStore.setReceived(received.pair.domain, received.receivedAt)
                    Inbox.add(received, caller.domain.registrable)
                }
                peers.recordsChanged(caller.domain)
                onReceived()
            }
        }
    }

    /** `EndFriendship`. The check of the key is before the answer, and the end is after it, in the order of the inbox. */
    suspend fun end(caller: Caller, message: EndFriendshipRequest) {
        val pair = pairOf(caller, message.senderUserName, message.recipientUserName)
        val id = message.friendshipId.toId()
        // The end of a friendship always arrives. A stranger can only cancel requests.
        val isStranger = !peers.isKnown(caller.domain)
        if (isStranger) {
            endsOfStranger.tryAcquire(caller.domain.registrable)?.let { throw FederationException(FederationError.RATE_LIMITED, it) }
        }
        val isPaused = inEqualTime {
            val account = accounts.byUserName(pair.recipient)
            val now = clock.nowInMicros()
            // The other instance can cancel its call after the commit, and the job must still start.
            withContext(NonCancellable) {
                database.write {
                    requirePlaceInInbox(caller)
                    if (isStranger) countStranger(caller, now)
                    // The key and the record must belong together.
                    shareDomains(setOf(pair.domain))
                    val records = FriendStore.records(accountIdOf(pair, account), pair.from, now)
                    val isPaused = records.receiveEnd(id, currentKeyOf(pair.domain, caller.key), now) is EndResult.Paused
                    val received = InboxMessage(pair, InboxKind.END, id, displayName = null, inviteProof = null, caller.key, now)
                    if (!isPaused) Inbox.add(received, caller.domain.registrable)
                    isPaused
                }.also { if (!it) onReceived() }
            }
        }
        if (isPaused) throw FederationException(FederationError.FRIENDSHIP_PAUSED)
    }

    /** The answer is the same for each recipient, because only an agreement of an own user makes a domain known. */
    private fun countStranger(caller: Caller, now: Instant) {
        if (!StrangerMessages.add(caller.domain.registrable, now)) throw FederationException(FederationError.RATE_LIMITED)
    }

    /**
     * The other instance tries again later. The share of a registrable domain keeps places for the others. Calls at the same time can take some
     * places more.
     */
    private fun requirePlaceInInbox(caller: Caller) {
        val hasPlace = Inbox.countOf(caller.domain.registrable) < inboxPlacesOfOwner && !Inbox.isFull(MAX_INBOX)
        if (!hasPlace) throw FederationException(FederationError.RATE_LIMITED)
    }

    /** `ConfirmFriendship` */
    suspend fun confirm(caller: Caller, message: ConfirmFriendshipRequest): ConfirmFriendshipResponse {
        val name = displayNameOf(message.accepterDisplayName)
        val pair = pairOf(caller, message.accepterUserName, message.requesterUserName)
        val id = message.friendshipId.toId()
        val superseded = if (message.presence.hasSupersededFriendshipId) message.supersededFriendshipId.toId() else null
        handleMessages(pair.from, CallKind.MESSAGE) { listOf(pair) }
        val result = inEqualTime {
            val account = accounts.byUserName(pair.recipient)
            withContext(NonCancellable) {
                database.write {
                    lockPair(pair)
                    val now = clock.nowInMicros()
                    val accountId = accountIdOf(pair, account)
                    FriendStore.endExpired(accountId, now)
                    val records = FriendStore.records(accountId, pair.from, now)
                    records.receiveConfirm(id, superseded, currentKeyOf(pair.domain, caller.key), name, now)
                        .also { if (it is ConfirmResult.Active && it.rows.isNotEmpty()) FriendStore.save(records, it.rows) }
                }.also { if (it is ConfirmResult.Active) peers.recordsChanged(caller.domain) }
            }
        }
        return when (result) {
            ConfirmResult.NotFound -> throw FederationException(FederationError.NO_REQUEST)
            ConfirmResult.Paused -> throw FederationException(FederationError.FRIENDSHIP_PAUSED)
            is ConfirmResult.Active -> ConfirmFriendshipResponse { friendshipId = ByteString(result.id.toByteArray()) }
        }
    }

    /**
     * Checks a read of the library or of a cover, in the order of "Authorization" in `docs/federation.md`.
     *
     * @throws FederationException with [FederationError.NOT_FRIENDS] or [FederationError.FRIENDSHIP_PAUSED], or with
     * [FederationError.RATE_LIMITED] when another call of the reader has the turn for too long
     */
    suspend fun authorizeRead(caller: Caller, friendshipId: ByteString, readerUserName: String, call: CallKind): AllowedRead {
        val id = friendshipId.toId()
        if (!USER_NAME.matches(readerUserName)) invalidArgument()
        val domain = caller.domain.toString()
        val reader = FriendAddress(readerUserName, domain)
        handleMessages(reader, call) { database.query { Inbox.pairsFrom(domain, readerUserName) } }
        // The other instance selects the ID of its requests. So one ID can be in the records of two users, and then it is no proof.
        val ownerId = database.query { FriendStore.ownersOf(reader, id, clock.nowInMicros()) }.singleOrNull() ?: notFriends()
        val owner = accounts.byId(ownerId) ?: notFriends()
        val pair = InboxPair(domain, readerUserName, owner.userName)
        val received = database.write {
            lockPair(pair)
            val now = clock.nowInMicros()
            val records = FriendStore.records(ownerId, reader, now)
            val isPaused = records.main?.isPausedByKey(PeerStore.get(domain)?.keys?.current) == true ||
                !instance.allowsContact(ownerId, domain) || !owner.isActive
            records.receiveRead(id, currentKeyOf(domain, caller.key), isPaused).also { if (it.rows.isNotEmpty()) FriendStore.save(records, it.rows) }
        }
        return when (received.result) {
            ReadResult.NotFriends -> notFriends()
            ReadResult.Paused -> throw FederationException(FederationError.FRIENDSHIP_PAUSED)
            is ReadResult.Allowed -> AllowedRead(ownerId, owner.userName)
        }
    }

    // The inbox.

    /**
     * Handles all messages. The registrable domains take turns with one message each, so a domain with many messages delays the others only by
     * one message in each round. A failure of one pair doesn't stop the other ones.
     *
     * It never waits for the turn of a sender, because all others would wait too. The call that has the turn starts the job again.
     */
    suspend fun handleInbox() {
        val start = TimeSource.Monotonic.markNow()
        val failed = mutableSetOf<InboxPair>()
        while (start.elapsedNow() < MAX_RUN) {
            var isDone = true
            for (pairs in database.query { Inbox.pairsByOwner() }) {
                if (pairs.any { it !in failed && handleFirst(it, failed) }) isDone = false
            }
            if (isDone) return
        }
        onReceived()
    }

    /** Handles the first message of [pair], or adds the pair to [failed]. Returns `false` when a call has the turn of the sender. */
    private suspend fun handleFirst(pair: InboxPair, failed: MutableSet<InboxPair>): Boolean {
        val sender = "${pair.from}"
        // Before the try. Otherwise the call can end between the two lines, and nothing starts the job again.
        skipped += sender
        return try {
            turns.tryWithPlaceOf(sender) {
                skipped -= sender
                handleNext(pair)
            }
        } catch (e: Exception) {
            // The timeout of a call is also a CancellationException.
            currentCoroutineContext().ensureActive()
            log.warn("The messages of another instance wait, because the service can't handle them now", e)
            failed += pair
            true
        }
    }

    /**
     * Handles the waiting messages of [sender] for a call. Each one has its own transaction and its own time.
     *
     * @param pairs runs in the turn of the sender. Before it, the result would show if the work for a message is over.
     */
    private suspend fun handleMessages(sender: FriendAddress, call: CallKind, pairs: suspend () -> List<InboxPair>) {
        try {
            turns.withPlaceOf("$sender", call.turnWait) {
                for (pair in pairs()) {
                    while (handleNext(pair)) currentCoroutineContext().ensureActive()
                }
            }
        } finally {
            if (skipped.remove("$sender")) onReceived()
        }
    }

    /**
     * Handles the first message of [pair]. Returns `false` when no message waits.
     *
     * The search for the message is in the fixed time too, also when it finds nothing. After long work for the message before it, PostgreSQL and
     * the threads were idle for a shorter time, and then the search is up to 0.05 ms faster. Outside the fixed time, this would show the
     * length of that work.
     *
     * A canceled call must not end the turn before the fixed time.
     */
    private suspend fun handleNext(pair: InboxPair): Boolean = withContext(NonCancellable) {
        inEqualTime {
            val message = database.query { Inbox.first(pair) }
            if (message != null) handle(message, accounts.byUserName(pair.recipient))
            message != null
        }
    }

    private suspend fun handle(message: InboxMessage, account: LocalAccount?) {
        val pair = message.pair
        try {
            database.write {
                lockPair(pair)
                // Another call can have handled it before the lock.
                if (Inbox.first(pair)?.id != message.id) return@write
                // The row must live longer than a request that starts now.
                PeerStore.setReceived(pair.domain, clock.nowInMicros())
                when (message.kind) {
                    InboxKind.REQUEST -> handleRequest(message, account)
                    InboxKind.END -> handleEnd(message, account)
                }
                Inbox.remove(message.id)
            }
        } catch (e: Exception) {
            giveUpLater(message, e)
        }
        FederationDomain.parse(pair.domain)?.let { peers.recordsChanged(it) }
        onNewMessage()
    }

    /** One message that always fails must not stop the other ones of its pair for ever. */
    private suspend fun giveUpLater(message: InboxMessage, cause: Exception) {
        val failures = message.failures + 1
        database.write { if (failures >= MAX_FAILURES) Inbox.remove(message.id) else Inbox.setFailures(message.id, failures) }
        if (failures < MAX_FAILURES) throw cause
        log.error("A message {} of another instance is lost after {} tries", message.kind, failures, cause)
    }

    /** The statements are the same for each recipient until both users agree (P-046). */
    private fun handleRequest(message: InboxMessage, account: LocalAccount?) {
        val now = clock.nowInMicros()
        val accountId = accountIdOf(message.pair, account)
        val from = message.pair.from
        FriendStore.endExpired(accountId, now)
        val records = FriendStore.records(accountId, from, now)
        val openInvites = FriendStore.inviteKeys(accountId, now)
        val maker = FriendAddress(message.pair.recipient, ownDomain)
        val invite = message.inviteProof?.let { proof ->
            InviteCodes.find(openInvites, proof) { InviteCodes.proof(it, message.friendshipId, from, maker) }
        }
        val waitingOwners = FriendStore.waitingDomains(accountId, now).map { ownerOf(it) }
        val isBlocking = FriendStore.isBlocked(accountId, from)
        // Both users agreed already when the own user sent a request. During a pause, the agreement gives no access (P-052).
        val key = message.currentKey()
        val keys = PeerStore.get(message.pair.domain)?.keys
        val linkKeyId = Outbox.linkKeyId(records.main?.id)
        val hasUnconfirmedLink = linkKeyId != null && keys?.confirms(key, linkKeyId) != true
        val hasSent = records.main?.state == FriendshipState.SENT && records.main.key == key && !hasUnconfirmedLink
        // The user of an account that is off can't answer, so the request has no effect, also with an invite link.
        val isRefusing = (!instance.allowsContact(accountId, message.pair.domain) || account?.isActive == false) && !hasSent
        val recipient = Recipient(
            accountId = accountId,
            records = records,
            isBlocking = isBlocking || isRefusing,
            isSeen = FriendStore.isSeen(accountId, from, message.friendshipId),
            hasInvite = invite != null,
            hasUnconfirmedLink = hasUnconfirmedLink,
            friends = FriendStore.countFriends(accountId, now),
            waiting = waitingOwners.size,
            waitingOfOwner = waitingOwners.count { it == ownerOf(message.pair.domain) },
        )
        val name = checkNotNull(message.displayName)
        val request = FriendRequest(message.friendshipId, from, name, senderId = null, key, now, hasOldKey = keys != null && key != keys.current)
        val received = recipient.receive(request)
        FriendStore.save(records, received.rows)
        FriendStore.addSeen(accountId, from, message.friendshipId, now)
        if (received.agreed == null) return
        FriendStore.removeInvalidInvitesTo(accountId, from)
        Outbox.add(OutboxKind.CONFIRM, received.agreed, now)
        if (received.usesInvite) {
            FriendStore.useInvite(checkNotNull(invite), now)
            FriendStore.addInviteUsedLetter(accountId, from, name, now)
        }
    }

    /** The statements are the same for each recipient, as in [handleRequest]. */
    private fun handleEnd(message: InboxMessage, account: LocalAccount?) {
        val now = clock.nowInMicros()
        val accountId = accountIdOf(message.pair, account)
        val from = message.pair.from
        FriendStore.endExpired(accountId, now)
        val records = FriendStore.records(accountId, from, now)
        // After a change of the key, the end has no effect.
        val key = message.currentKey()
        val result = records.receiveEnd(message.friendshipId, key, now)
        FriendStore.save(records, result.rowsToStore(accountId, from, key, now))
        // The request with this ID can arrive later. The limit bounds the rows of a hostile instance.
        if (markersOfOwner.tryAcquire(ownerOf(message.pair.domain)) == null) FriendStore.addSeen(accountId, from, message.friendshipId, now)
    }

    /** The account can be deleted after the lookup. */
    private fun accountIdOf(pair: InboxPair, account: LocalAccount?): Uuid {
        val nobody = nobody(pair.recipient)
        val id = account?.id ?: nobody
        return if (FriendStore.isDeleted(id)) nobody else id
    }

    /**
     * The key of the instance can have changed with a proof after the check of the signature. Then the record has the new key, and the
     * message counts as one with this key. Call it with the lock of the domain.
     */
    private fun currentKeyOf(domain: String, key: InstancePublicKey): InstancePublicKey =
        PeerStore.get(domain)?.keys?.successorOf(key) ?: key

    private fun InboxMessage.currentKey(): InstancePublicKey = currentKeyOf(pair.domain, key)

    /** The lock of the recipient has the user name, so it works for a name without an account too. */
    private fun JdbcTransaction.lockPair(pair: InboxPair) {
        lockAccounts(setOf(pair.recipient))
        shareDomains(setOf(pair.domain))
    }

    private fun ownerOf(domain: String?): String = domain?.let(FederationDomain::parse)?.registrable.orEmpty()

    private val InboxPair.from get() = FriendAddress(sender, domain)

    private fun pairOf(caller: Caller, sender: String, recipient: String): InboxPair {
        if (!USER_NAME.matches(sender) || !USER_NAME.matches(recipient)) invalidArgument()
        return InboxPair(caller.domain.toString(), sender, recipient)
    }

    private fun displayNameOf(name: String): String {
        val isValid = name.codePointCount(0, name.length) <= MAX_NAME_LENGTH && name.none { it.isISOControl() }
        return cleanName(name).takeIf { isValid && it.isNotEmpty() } ?: invalidArgument()
    }

    private fun ByteString.toId(): Uuid = if (size == Uuid.SIZE_BYTES) Uuid.fromByteArray(toByteArray()) else invalidArgument()

    private fun invalidArgument(): Nothing = throw FederationException(FederationError.INVALID_ARGUMENT)

    private fun notFriends(): Nothing = throw FederationException(FederationError.NOT_FRIENDS)

    private companion object {
        val log = LoggerFactory.getLogger(ReceivedMessages::class.java)

        // The frozen limits of v1.
        val USER_NAME = Regex("[a-z0-9_-]{3,30}")
        const val MAX_NAME_LENGTH = 60
        const val PROOF_BYTES = 32

        /** For one registrable domain in 1 hour. */
        const val MESSAGES_OF_OWNER = 60
        const val MAX_INBOX = 10_000L
        const val MAX_FAILURES = 5

        /** After this time, the job starts again, so that messages with a failure get their next try while others arrive. */
        val MAX_RUN = 10.seconds

        /** A read can wait two times before its first message, and it must still have time for the work. */
        val CallKind.turnWait: Duration get() = patience / 3
    }
}
