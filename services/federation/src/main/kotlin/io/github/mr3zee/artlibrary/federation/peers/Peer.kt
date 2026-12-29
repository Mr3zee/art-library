package io.github.mr3zee.artlibrary.federation.peers

import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument.KeyChange
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.common.federation.PinnedKey
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import java.time.LocalDate
import java.time.ZoneOffset
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant
import kotlin.time.toJavaInstant

/** The time before each load of the recheck: the loads are 1, 3, and 6 hours after the first document with the new key. */
private val RECHECK_GAPS = listOf(1.hours, 2.hours, 3.hours)

internal val DOCUMENT_LIFETIME = 24.hours
private val FIRST_LOAD_RETRY = 5.minutes
private val LAST_LOAD_RETRY = 1.hours

/** The least time between two loads that a failed call causes. An attacker on the network can cause such calls. */
internal val LEAST_LOAD_GAP = 5.minutes

/**
 * The keys of another instance. See "Pinning a key" in `docs/federation.md`.
 *
 * @property pin the trusted key
 * @property currentSince the time when this instance got [current]. It stays when a user accepts the key.
 * @property offered a new key without a proof. The recheck is over, and each user decides about it.
 * @property candidate a new key without a proof during the recheck. It gives no access and pauses nothing.
 */
internal data class PeerKeys(
    val pin: PinnedKey,
    val currentSince: Instant,
    val offered: PinnedKey? = null,
    val candidate: Candidate? = null,
) {
    /** @property checks the number of later documents with the same key */
    data class Candidate(val key: InstancePublicKey, val checks: Int, val nextCheck: Instant)

    /** The key that the instance has now. A friendship with another key is paused. */
    val current: InstancePublicKey get() = (offered ?: pin).key

    /** The keys that can sign a call. */
    fun find(keyId: String): InstancePublicKey? = listOfNotNull(pin.key, offered?.key).find { it.id == keyId }

    /**
     * Returns the key that replaced [key] with a proof, or [key]. A message that waited during a rotation has the signature of the old key,
     * and it counts as a message with the new one.
     */
    fun successorOf(key: InstancePublicKey): InstancePublicKey = when {
        key in pin.olderKeys -> pin.key
        key != pin.key && offered != null && key in offered.olderKeys -> offered.key
        else -> key
    }

    /** The key ID is in the key list of the current document. */
    fun hasInList(keyId: String): Boolean = keyId in (offered ?: pin).keyIds

    /** The key ID belongs to [key], or to a key that [key] replaced with a proof. */
    fun confirms(key: InstancePublicKey, keyId: String): Boolean =
        listOfNotNull(pin, offered).any { it.key == key && keyId in it.keyIds }

    /** @property replaced each friendship with one of these keys gets the current key: a proof connects them */
    class Update(val keys: PeerKeys, val replaced: Set<InstancePublicKey>)

    /** Returns `null` for old data. It counts as a failed load. */
    fun update(document: InstanceDocument, now: Instant): Update? = when (document.compareWith(pin)) {
        KeyChange.NONE -> Update(PeerKeys(pin, if (offered == null) currentSince else now), emptySet())
        KeyChange.PROVEN -> Update(PeerKeys(pin.replaceWith(document), now), document.provenOlderKeys.toSet())
        KeyChange.OUTDATED -> null
        KeyChange.UNPROVEN -> when (offered?.let(document::compareWith)) {
            KeyChange.NONE -> Update(copy(candidate = null), emptySet())
            KeyChange.PROVEN -> Update(PeerKeys(pin, now, offered.replaceWith(document)), document.provenOlderKeys.toSet())
            KeyChange.OUTDATED -> null
            KeyChange.UNPROVEN, null -> Update(recheck(document, now), emptySet())
        }
    }

    private fun recheck(document: InstanceDocument, now: Instant): PeerKeys {
        val key = document.currentKey
        if (candidate?.key != key) return copy(candidate = Candidate(key, checks = 0, now + RECHECK_GAPS[0]))
        if (now < candidate.nextCheck) return this
        val checks = candidate.checks + 1
        if (checks < RECHECK_GAPS.size) return copy(candidate = Candidate(key, checks, now + RECHECK_GAPS[checks]))
        return PeerKeys(pin, now, offered = pin.replaceWith(document))
    }

    companion object {
        fun first(document: InstanceDocument, now: Instant) = PeerKeys(PinnedKey.first(document), now)
    }
}

/** The IDs of the key list. */
internal val PinnedKey.keyIds: Set<String> get() = (olderKeys + key).map { it.id }.toSet()

/** What the administrator sees about a failed call. */
internal enum class PeerError { NO_CONNECTION, NO_DOCUMENT, NO_VALID_SIGNATURE, CLOCK_SKEW, NOT_ALLOWED, INCOMPATIBLE }

/**
 * Days without a time, so that the administrator doesn't learn when a user had contact (P-049).
 *
 * @property since the first day of the same error in a row
 * @property day the last day
 */
internal data class LastError(val kind: PeerError, val since: LocalDate, val day: LocalDate) {
    /** The administrator sees an error for 30 days. */
    fun isRecent(now: Instant): Boolean = day >= now.toDay().minusDays(30)
}

/**
 * Another instance that an own user has contact with, or that sent a message in the last [ROW_LIFETIME].
 *
 * @property keys `null` when no document arrived yet
 * @property pinEndpoints the last endpoints with a signature by the pinned key, or by a key that it replaced with a proof
 * @property offeredEndpoints the last endpoints with a signature by the offered key
 * @property endpointChecks the document has other endpoints without a proof: the number of later loads with them. Otherwise `null`.
 * @property features `null` when they aren't known
 * @property featuresAt the last answer to `GetCapabilities`, or `null` when the next call is due
 * @property loadedAt the last try to load the document
 * @property callFailures the failed calls in a row
 * @property callAt the next call, when [isOffline]
 * @property isReachable `null` before the first call
 */
internal data class Peer(
    val domain: FederationDomain,
    val loadAt: Instant,
    val keys: PeerKeys? = null,
    val pinEndpoints: SignedEndpoints = SignedEndpoints.NONE,
    val offeredEndpoints: SignedEndpoints = SignedEndpoints.NONE,
    val endpointChecks: Int? = null,
    val features: Set<String>? = null,
    val featuresAt: Instant? = null,
    val loadedAt: Instant? = null,
    val loadFailures: Int = 0,
    val callFailures: Int = 0,
    val callAt: Instant? = null,
    val isReachable: Boolean? = null,
    val lastError: LastError? = null,
) {
    val isOffline: Boolean get() = callFailures >= FAILURES_OF_OFFLINE

    /** The endpoints for a call. They have a proof by the current key, also when the document has other ones now. */
    val endpoints: List<PublicEndpoint> get() = (if (keys?.offered != null) offeredEndpoints else pinEndpoints).list

    /**
     * No call goes out during a recheck: a short attack on DNS must not get the names and the IDs in it. It is the same without endpoints
     * that have a proof.
     */
    val holdsMessages: Boolean get() = keys == null || keys.candidate != null || endpoints.isEmpty()

    /** The offered key becomes the pinned key. */
    fun acceptOffer(): Peer {
        val offered = keys?.offered ?: return this
        return copy(
            keys = PeerKeys(offered, keys.currentSince, candidate = keys.candidate),
            pinEndpoints = offeredEndpoints,
            offeredEndpoints = SignedEndpoints.NONE,
        )
    }

    private companion object {
        const val FAILURES_OF_OFFLINE = 5
    }
}

/**
 * @property version the highest number that the key signed. `null` before the first document of the key. A lower number shows an old document,
 *   and its endpoint can belong to somebody else now.
 */
internal data class SignedEndpoints(val list: List<PublicEndpoint>, val version: Long?) {
    companion object {
        val NONE = SignedEndpoints(emptyList(), version = null)
    }
}

/** @property replaced as in [PeerKeys.Update] */
internal class PeerUpdate(val peer: Peer, val replaced: Set<InstancePublicKey>)

/** A failed load is never a change of a key. */
internal fun Peer.withLoad(load: DocumentLoad, now: Instant): PeerUpdate {
    val document = (load as? DocumentLoad.Loaded)?.document
    val update = document?.let { keys?.update(it, now) ?: if (keys == null) PeerKeys.Update(PeerKeys.first(it, now), emptySet()) else null }
    if (document == null || update == null) {
        val delay = (FIRST_LOAD_RETRY * (1 shl loadFailures.coerceAtMost(10))).coerceAtMost(LAST_LOAD_RETRY)
        return PeerUpdate(copy(loadedAt = now, loadAt = now + delay, loadFailures = loadFailures + 1), emptySet())
    }
    val loaded = withKeys(update.keys).copy(
        loadedAt = now,
        loadAt = update.keys.candidate?.nextCheck ?: (now + DOCUMENT_LIFETIME),
        loadFailures = 0,
    )
    // The endpoints of a key that nobody trusts yet have no effect.
    val isTrusted = document.currentKey == update.keys.current
    return PeerUpdate(if (isTrusted) loaded.withEndpointsOf(document, now) else loaded, update.replaced)
}

/**
 * Uses the endpoints of a document with the current key. A new endpoint needs a signature with a higher number than before. Without it, the
 * owner of the domain, of the web host, or of a false certificate can have written it, or it comes from an old document. The calls then
 * continue to the last endpoints with a proof, and the administrator sees the error.
 */
private fun Peer.withEndpointsOf(document: InstanceDocument, now: Instant): Peer {
    val known = if (keys?.offered != null) offeredEndpoints else pinEndpoints
    val listed = document.publicEndpoints()
    val version = document.endpointsVersion
    val isNew = version != null && (known.version == null || version > known.version)
    if (isNew || listed == known.list) {
        val signed = SignedEndpoints(listed, if (isNew) version else known.version)
        return withCurrentEndpoints(signed).copy(
            endpointChecks = null,
            lastError = lastError?.takeIf { it.kind != PeerError.NO_DOCUMENT },
        )
    }
    val checks = if (endpointChecks == null) 0 else endpointChecks + 1
    return copy(
        endpointChecks = checks,
        loadAt = now + (RECHECK_GAPS.getOrNull(checks) ?: LAST_LOAD_RETRY),
    ).withError(PeerError.NO_DOCUMENT, now)
}

/** The first day stays while the same error comes again. */
internal fun Peer.withError(kind: PeerError, now: Instant): Peer {
    val before = lastError?.takeIf { it.kind == kind && it.isRecent(now) }
    val today = now.toDay()
    return copy(lastError = LastError(kind, since = before?.since ?: today, day = today))
}

private fun Instant.toDay(): LocalDate = toJavaInstant().atOffset(ZoneOffset.UTC).toLocalDate()

private fun Peer.withCurrentEndpoints(endpoints: SignedEndpoints) =
    if (keys?.offered != null) copy(offeredEndpoints = endpoints) else copy(pinEndpoints = endpoints)

/** The endpoints stay with the key that signed them. A key with a proof takes the endpoints of the key before it and counts from the start. */
private fun Peer.withKeys(new: PeerKeys): Peer {
    val old = keys
    return copy(
        keys = new,
        pinEndpoints = if (old == null || old.pin.key == new.pin.key) pinEndpoints else pinEndpoints.copy(version = null),
        offeredEndpoints = when {
            new.offered == null || old?.offered == null -> SignedEndpoints.NONE
            old.offered.key == new.offered.key -> offeredEndpoints
            // Without a proof between them, the new key has no endpoints before its own document.
            old.offered.key in new.offered.olderKeys -> offeredEndpoints.copy(version = null)
            else -> SignedEndpoints.NONE
        },
    )
}

internal fun InstanceDocument.publicEndpoints(): List<PublicEndpoint> = endpoints.map { PublicEndpoint(it.host, it.port) }
