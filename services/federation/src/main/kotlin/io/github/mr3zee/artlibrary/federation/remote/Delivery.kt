package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.FederationReason
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.federation.friends.AccountDirectory
import io.github.mr3zee.artlibrary.federation.friends.FriendStore
import io.github.mr3zee.artlibrary.federation.friends.LocalAccount
import io.github.mr3zee.artlibrary.federation.friends.endForInvalidInvite
import io.github.mr3zee.artlibrary.federation.friends.receiveConfirmAnswer
import io.github.mr3zee.artlibrary.federation.instance.Instance
import io.github.mr3zee.artlibrary.federation.lockAccounts
import io.github.mr3zee.artlibrary.federation.nowInMicros
import io.github.mr3zee.artlibrary.federation.peers.DOCUMENT_LIFETIME
import io.github.mr3zee.artlibrary.federation.peers.KnownPeers
import io.github.mr3zee.artlibrary.federation.peers.LEAST_LOAD_GAP
import io.github.mr3zee.artlibrary.federation.peers.Peer
import io.github.mr3zee.artlibrary.federation.peers.PeerError
import io.github.mr3zee.artlibrary.federation.peers.PeerStore
import io.github.mr3zee.artlibrary.federation.shareDomains
import io.github.mr3zee.artlibrary.federation.v1.ConfirmFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.EndFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.RequestFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.invoke
import java.time.ZoneOffset
import java.util.concurrent.ConcurrentHashMap
import kotlin.random.Random
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant
import kotlin.time.toJavaInstant
import kotlin.uuid.Uuid
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import org.slf4j.LoggerFactory

/** The name in `GetCapabilitiesResponse.features`: the instance understands the proof of an invite. */
internal const val FRIEND_INVITES = "friend-invites"

/**
 * Sends the messages of the outbox, loads the documents that are due, and asks for the features of the other instances. See "Retries
 * and delivery" in `docs/federation.md`.
 *
 * One domain has one call at a time. A domain that doesn't answer never stops another one.
 *
 * @param load loads a document, or returns `null` when the limit for loads is reached
 */
internal class Delivery(
    private val database: ServiceDatabase,
    private val accounts: AccountDirectory,
    private val instance: Instance,
    private val peers: KnownPeers,
    private val calls: InstanceCalls,
    private val clock: Clock,
    private val random: Random = Random.Default,
    private val load: suspend (FederationDomain) -> DocumentLoad?,
) {
    private val busy = ConcurrentHashMap.newKeySet<FederationDomain>()
    private val places = Semaphore(MAX_DOMAINS)

    /** Does everything that is due now. A second call at the same time skips the domains that the first one works on. */
    suspend fun run() = coroutineScope {
        val now = clock.nowInMicros()
        val (all, needed, domains) = database.query { Triple(PeerStore.all(), PeerStore.neededDomains(now), Outbox.domains().toSet()) }
        for (peer in all) {
            val name = peer.domain.toString()
            // A load of a document that only a received request needs would show that its recipient exists (P-046).
            val hasWork = name in needed && peer.loadAt <= now || needsFeatures(peer) || name in domains
            if (!hasWork || !instance.allows(peer.domain.toString()) || !busy.add(peer.domain)) continue
            launch {
                try {
                    places.withPermit { work(peer.domain) }
                } catch (e: Exception) {
                    // The timeout of a call is also a CancellationException. One domain must not stop the other ones.
                    currentCoroutineContext().ensureActive()
                    log.warn("The messages to another instance wait, because this instance can't send them now", e)
                } finally {
                    busy.remove(peer.domain)
                }
            }
        }
    }

    private suspend fun work(domain: FederationDomain) {
        val peer = peer(domain) ?: return
        if (peer.loadAt <= clock.nowInMicros()) loadDocument(domain)
        askForFeatures(domain)
        do {
            val isSent = sendNext(domain)
        } while (isSent)
    }

    private suspend fun peer(domain: FederationDomain): Peer? = database.query { PeerStore.get(domain) }

    private suspend fun loadDocument(domain: FederationDomain, showsError: Boolean = true) {
        load(domain)?.let { peers.update(domain, it, showsError) }
    }

    /** After a call without a signed answer: the instance can have another key or another endpoint. */
    suspend fun loadAfterFailure(domain: FederationDomain, showsError: Boolean = true) {
        val loadedAt = peer(domain)?.loadedAt
        if (loadedAt == null || clock.nowInMicros() - loadedAt >= LEAST_LOAD_GAP) loadDocument(domain, showsError)
    }

    /** The administrator sees no new error and no new day of an error, because they would show the day of a visit (P-049). */
    suspend fun loadAfterVisit(domain: FederationDomain) = loadAfterFailure(domain, showsError = false)

    // The features.

    /** It is also the health check, and it tells the other instance about a new own key. */
    private fun needsFeatures(peer: Peer): Boolean {
        val now = clock.nowInMicros()
        val isDue = peer.featuresAt == null || now - peer.featuresAt >= DOCUMENT_LIFETIME
        return isDue && peers.isKnown(peer.domain) && peer.canCall(now)
    }

    private fun Peer.canCall(now: Instant) = !holdsMessages && (callAt == null || callAt <= now)

    private suspend fun askForFeatures(domain: FederationDomain) {
        val peer = peer(domain) ?: return
        if (!needsFeatures(peer)) return
        try {
            loadFeatures(peer)
        } catch (e: CallFailure) {
            fail(peer, e)
        }
    }

    private suspend fun loadFeatures(peer: Peer): Set<String> {
        val answer = calls.getCapabilities(peer.destination())
        val features = answer.features.filter(FEATURE::matches).take(MAX_FEATURES).toSet()
        val now = clock.nowInMicros()
        succeed(peer) { it.copy(features = features, featuresAt = now) }
        return features
    }

    /** Only an instance with the feature gets the proof of an invite. */
    private suspend fun hasInvites(peer: Peer): Boolean {
        val isFresh = peer.featuresAt != null && clock.nowInMicros() - peer.featuresAt < DOCUMENT_LIFETIME
        return FRIEND_INVITES in (peer.features.takeIf { isFresh } ?: loadFeatures(peer))
    }

    private fun Peer.destination() = Destination(domain, endpoints, checkNotNull(keys).current)

    // The messages.

    /**
     * Sends one message. Returns false when nothing else can go out now.
     *
     * For each pair of users, only the first message can go out. A message for another key than the current one waits for its user, and
     * the messages of a later friendship don't wait for it.
     */
    private suspend fun sendNext(domain: FederationDomain): Boolean {
        val now = clock.nowInMicros()
        val peer = peer(domain) ?: return false
        val key = peer.keys?.current ?: return false
        if (peer.holdsMessages || !instance.allows(domain.toString())) return false
        if (peer.isOffline && peer.callAt != null && peer.callAt > now) return false
        val due = database.query {
            val disabled = instance.disabledAccountIds()
            Outbox.messages(domain.toString(), now)
                .filter { it.recordKey == key && it.accountId !in disabled }
                .distinctBy { it.accountId to it.to }
                .filter { it.nextTryAt <= now }
        }
        if (due.isEmpty()) return false
        // The messages of an account that is off wait. They don't count as failed.
        val inactive = accounts.inactiveIds()
        val message = due.firstOrNull { it.accountId !in inactive } ?: return false
        try {
            send(message, peer, key)
        } catch (e: Exception) {
            // Otherwise a failure that always happens repeats without a delay.
            currentCoroutineContext().ensureActive()
            postpone(message, 1.minutes)
            throw e
        }
        return true
    }

    private suspend fun send(message: OutboxMessage, peer: Peer, key: InstancePublicKey) {
        val account = accounts.byId(message.accountId)
            ?: message.deletedSender?.let { LocalAccount(message.accountId, it, displayName = "") }
        if (account == null) {
            // The account is deleted, and the deletion didn't get to this service yet.
            log.info("A message to another instance waits, because its account doesn't exist")
            return postpone(message, 1.hours)
        }
        // The administrator turned it off a moment ago.
        if (!account.isActive) return postpone(message, 1.minutes)
        // After the first try, the other instance can have the request. Then the user must see "sent", and a cancel must tell the other instance.
        if (message.invite != null && !message.isTried && peer.keys?.hasInList(message.invite.keyId) != true) {
            return checkInvite(message, message.invite.keyId, account)
        }
        try {
            val to = peer.destination()
            when (message.kind) {
                OutboxKind.REQUEST -> {
                    val hasProof = message.invite != null && hasInvites(peer)
                    if (message.invite != null && !message.isTried && !database.write { Outbox.setTried(message.id) }) return
                    calls.requestFriendship(to, message.toRequest(account, hasProof))
                    finish(message)
                }

                OutboxKind.CONFIRM -> {
                    val answer = calls.confirmFriendship(to, message.toConfirm(account)).friendshipId
                    if (answer.size != Uuid.SIZE_BYTES) throw CallFailure(isSigned = true, GrpcStatusCode.INTERNAL)
                    finishConfirm(message, account, key, Uuid.fromByteArray(answer.toByteArray()))
                }

                OutboxKind.END -> {
                    calls.endFriendship(to, message.toEnd(account))
                    finish(message)
                }
            }
            succeed(peer)
        } catch (e: CallFailure) {
            // The only error that ends a friendship.
            if (message.kind == OutboxKind.CONFIRM && e.isSigned && e.code == GrpcStatusCode.NOT_FOUND) {
                finishConfirm(message, account, key, commonId = null)
                succeed(peer)
            } else {
                val delay = delayAfter(message.failures, e)
                val nextTryAt = clock.nowInMicros() + delay
                database.write { Outbox.postpone(message.id, message.failures + 1, nextTryAt) }
                fail(peer, e)
            }
        }
    }

    /**
     * The key of the invite link isn't in the key list of the instance. An old document, for example from a cache, has the same effect as a
     * wrong link. So the request ends only after two documents without the key. Until then, it stays "sent".
     *
     * The decision uses only the link and the public document, and it comes before each contact about the request. So it tells the sender
     * nothing about the recipient (P-046, P-058).
     */
    private suspend fun checkInvite(message: OutboxMessage, keyId: String, account: LocalAccount) {
        val before = database.query { linkState(message) }
        val isLoadDue = before.missedAt == null || clock.nowInMicros() >= before.missedAt + LINK_CHECK_GAP
        if (!before.hasKey(keyId) && !before.isWrong && isLoadDue) loadAfterFailure(message.domain)
        val state = database.query { linkState(message) }
        val loadedAt = state.peer?.loadedAt
        when {
            state.hasKey(keyId) -> postpone(message, Duration.ZERO)
            state.isWrong -> endForInvalidInvite(message, keyId, account)
            loadedAt == null || state.peer.loadFailures > 0 -> postpone(message, 1.hours)
            else -> {
                val next = maxOf(loadedAt + LEAST_LOAD_GAP, state.missedAt?.plus(LINK_CHECK_GAP) ?: loadedAt)
                postpone(message, (next - clock.nowInMicros()).coerceAtLeast(1.minutes))
            }
        }
    }

    /** @property missedAt the time of the first document without the key of the link. Each document with the key removes it. */
    private class LinkState(val peer: Peer?, val missedAt: Instant?) {
        fun hasKey(keyId: String) = peer?.keys?.hasInList(keyId) == true

        /** The last load is the second document without the key. */
        val isWrong: Boolean
            get() = missedAt != null && peer?.loadedAt != null && peer.loadFailures == 0 && !peer.holdsMessages &&
                peer.loadedAt >= missedAt + LINK_CHECK_GAP
    }

    private fun linkState(message: OutboxMessage) = LinkState(PeerStore.get(message.domain), Outbox.linkMissedAt(message.id))

    private val OutboxMessage.domain get() = checkNotNull(to.domain?.let(FederationDomain::parse))

    private suspend fun endForInvalidInvite(message: OutboxMessage, keyId: String, account: LocalAccount) {
        database.write {
            lockAccounts(setOf(account.userName))
            shareDomains(setOf(message.domain.toString()))
            // Another load can have changed the keys, and the user can have canceled the request.
            val state = linkState(message)
            if (state.hasKey(keyId) || !state.isWrong) return@write
            if (!Outbox.remove(message.id)) return@write
            val now = clock.nowInMicros()
            FriendStore.endExpired(message.accountId, now)
            val records = FriendStore.records(message.accountId, message.to, now)
            val rows = records.endForInvalidInvite(message.friendshipId, now)
            if (rows.isNotEmpty()) FriendStore.save(records, rows)
        }
        peers.recordsChanged(message.domain)
    }

    private suspend fun finish(message: OutboxMessage) {
        database.write {
            Outbox.remove(message.id)
            // The deletion of the account kept the record only for this message.
            if (message.kind == OutboxKind.END && FriendStore.isDeleted(message.accountId) || message.deletedSender != null) {
                FriendStore.deleteRecord(message.recordId)
            }
        }
    }

    /** @param commonId `null` when no request waits for the confirmation */
    private suspend fun finishConfirm(message: OutboxMessage, account: LocalAccount, key: InstancePublicKey, commonId: Uuid?) {
        database.write {
            lockAccounts(setOf(account.userName))
            shareDomains(setOf(checkNotNull(message.to.domain)))
            val now = clock.nowInMicros()
            val records = FriendStore.records(message.accountId, message.to, now)
            // The key changed during the call, so the answer has the signature of the old one. The message goes out again.
            if (records.main?.matches(message.friendshipId) == true && records.main.key != key) return@write
            if (!Outbox.remove(message.id)) return@write
            FriendStore.endExpired(message.accountId, now)
            val rows = records.receiveConfirmAnswer(message.friendshipId, message.supersededId, commonId, now)
            if (rows.isNotEmpty()) FriendStore.save(records, rows)
        }
        FederationDomain.parse(checkNotNull(message.to.domain))?.let { peers.recordsChanged(it) }
    }

    /** The other instance isn't the reason, so it isn't a failure of the instance. */
    private suspend fun postpone(message: OutboxMessage, delay: Duration) {
        val nextTryAt = clock.nowInMicros() + delay
        database.write { Outbox.postpone(message.id, message.failures, nextTryAt) }
    }

    /** `docs/federation.md`: "Retries and delivery". */
    private fun delayAfter(failures: Int, failure: CallFailure): Duration {
        // The other instance loads the keys of this one after the first answer.
        val isKeyUnknown = failure.code == GrpcStatusCode.UNAUTHENTICATED && failure.reason == null
        val delay = if (isKeyUnknown && failures < FIRST_DELAYS.size) {
            FIRST_DELAYS[failures]
        } else {
            val step = if (isKeyUnknown) failures - FIRST_DELAYS.size else failures
            (1.minutes * (1 shl step.coerceIn(0, 10))).coerceAtMost(MAX_DELAY) * random.nextDouble(0.8, 1.2)
        }
        return maxOf(delay, failure.retryAfter ?: Duration.ZERO)
    }

    // The state of the other instance.

    private suspend fun succeed(peer: Peer, change: (Peer) -> Peer = { it }) {
        val wasOffline = peers.change(peer.domain) { stored ->
            // The calls work with the old endpoints, but the document still needs the administrator.
            val hasFalseEndpoints = stored.endpointChecks != null
            change(stored).copy(
                callFailures = 0, callAt = null, isReachable = true,
                lastError = stored.lastError.takeIf { hasFalseEndpoints },
                lastErrorDay = stored.lastErrorDay.takeIf { hasFalseEndpoints },
            )
        }?.isOffline == true
        // The other messages waited only because of the failures of the instance.
        if (wasOffline) database.write { Outbox.retryAllNow(peer.domain.toString(), clock.nowInMicros()) }
    }

    private suspend fun fail(peer: Peer, failure: CallFailure) {
        val now = clock.nowInMicros()
        val error = when {
            failure.reason == FederationReason.CLOCK_SKEW -> PeerError.CLOCK_SKEW
            failure.isSigned && failure.reason == FederationReason.INSTANCE_NOT_ALLOWED -> PeerError.NOT_ALLOWED
            failure.isSigned && failure.code == GrpcStatusCode.UNIMPLEMENTED -> PeerError.INCOMPATIBLE
            failure.isSigned -> null
            failure.code == GrpcStatusCode.UNAVAILABLE -> PeerError.NO_CONNECTION
            else -> PeerError.NO_VALID_SIGNATURE
        }
        // A signed answer shows that the instance works. Its own message waits, but the other ones don't.
        val isReachable = failure.isSigned
        peers.change(peer.domain) { stored ->
            val failures = if (isReachable && error == null) 0 else stored.callFailures + 1
            stored.copy(
                callFailures = failures,
                callAt = now + delayAfter(stored.callFailures, failure),
                isReachable = isReachable,
                lastError = error ?: stored.lastError,
                lastErrorDay = if (error == null) stored.lastErrorDay else now.toJavaInstant().atOffset(ZoneOffset.UTC).toLocalDate(),
            )
        }
        log.info("A call to another instance failed: {}, {}, signed: {}", failure.code, failure.reason, failure.isSigned)
        if (!failure.isSigned) loadAfterFailure(peer.domain)
    }

    private fun OutboxMessage.toRequest(account: LocalAccount, hasProof: Boolean) = RequestFriendshipRequest {
        val message = this@toRequest
        friendshipId = message.friendshipId.toByteString()
        senderUserName = account.userName
        senderDisplayName = account.displayName
        recipientUserName = to.userName
        if (hasProof) inviteProof = ByteString(checkNotNull(message.invite).proof)
    }

    private fun OutboxMessage.toConfirm(account: LocalAccount) = ConfirmFriendshipRequest {
        val message = this@toConfirm
        friendshipId = message.friendshipId.toByteString()
        accepterUserName = account.userName
        accepterDisplayName = account.displayName
        requesterUserName = to.userName
        message.supersededId?.let { supersededFriendshipId = it.toByteString() }
    }

    private fun OutboxMessage.toEnd(account: LocalAccount) = EndFriendshipRequest {
        friendshipId = this@toEnd.friendshipId.toByteString()
        senderUserName = account.userName
        recipientUserName = to.userName
    }

    private fun Uuid.toByteString() = ByteString(toByteArray())

    private companion object {
        val log = LoggerFactory.getLogger(Delivery::class.java)
        val FIRST_DELAYS = listOf(5.seconds, 15.seconds, 60.seconds)
        val MAX_DELAY = 6.hours

        /** The least time between the two documents that show a wrong invite link. */
        val LINK_CHECK_GAP = 1.hours

        /** The domains with a call at the same time. */
        const val MAX_DOMAINS = 16

        // The frozen limits of v1.
        val FEATURE = Regex("[^\\s]{1,50}")
        const val MAX_FEATURES = 100
    }
}
