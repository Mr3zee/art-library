package io.github.mr3zee.artlibrary.api.federation

import kotlin.time.Instant
import kotlinx.serialization.Serializable

/**
 * The contact of this instance with other instances, for the administrator. It has no friendship, no user, and no time
 * of a contact (P-049, P-052). Each change returns the complete new state.
 */
@Serializable
data class FederationSettings(
    /** `null`: the configuration has no domain. Only [FederationMode.OFF] is possible. */
    val domain: String? = null,
    val mode: FederationMode = FederationMode.UNKNOWN,
    /** `null` without a domain. */
    val key: InstanceKey? = null,
    /** The oldest is first. */
    val rules: List<InstanceRule> = emptyList(),
    /** In alphabetical order. */
    val knownInstances: List<KnownInstance> = emptyList(),
    /** `host:port` for other instances, as the document has it. `null` without a domain. */
    val endpoint: String? = null,
    /** The number of the [endpoint] in the document. It only rises. `null` without a domain. */
    val endpointsVersion: Long? = null,
    /** The first day of [ownKeyRejected], for example `2026-12-23`, in UTC. `null` when it is false. */
    val ownKeyRejectedSince: String? = null,
    /** The reverse proxy in front of the web app, not the one for other instances. */
    val proxy: ProxyState = ProxyState.UNKNOWN,
) {
    /**
     * All [knownInstances] have the error [InstanceErrorKind.NO_VALID_SIGNATURE]. The own key can be one that this instance replaced already, for
     * example after the restore of an old backup.
     */
    val ownKeyRejected: Boolean get() = ownKeyRejectedSince != null
}

/** What the gateway saw in the last hour. A problem means that all users behind the proxy share one limit for passwords. */
@Serializable
enum class ProxyState {
    /** A value that a newer server added. */
    UNKNOWN,
    NO_PROBLEM,

    /** `GATEWAY_TRUSTED_PROXIES` doesn't have the address of a proxy in the own network. */
    NOT_TRUSTED,

    /** A trusted proxy sends no valid address of its client in `X-Forwarded-For`. */
    CLIENT_NOT_NAMED,
}

@Serializable
enum class FederationMode {
    /** The server never sends this value. A client uses it for a value that a newer server added. */
    UNKNOWN,
    OFF,

    /** All instances except the blocked ones. */
    OPEN,

    /** Only the instances on the allowlist that aren't blocked. */
    ALLOWLIST,
}

@Serializable
data class InstanceKey(
    /** Two friends can compare it. */
    val id: String,
    /** False: ask for a new backup. */
    val backupConfirmed: Boolean,
    /** A rotation waits until the domain has the new [document]. */
    val rotationWaits: Boolean = false,
    /** The JSON text for `/.well-known/art-library`. */
    val document: String,
    /** The new key while [rotationWaits]. The value for [FinishKeyRotationRequest]. */
    val nextKeyId: String? = null,
    /** The time when the key with this [id] became the current one. */
    val currentSince: Instant,
)

@Serializable
data class InstanceRule(val id: String, val list: RuleList = RuleList.UNKNOWN, val pattern: String)

@Serializable
enum class RuleList {
    /** The server never sends this value. */
    UNKNOWN,

    /** It wins over [ALLOW]. */
    BLOCK,

    /** It has an effect only with [FederationMode.ALLOWLIST]. */
    ALLOW,
}

@Serializable
data class KnownInstance(
    val domain: String,
    val reachability: Reachability = Reachability.UNKNOWN,
    val lastError: InstanceError? = null,
    /** The key changed without proof. Each user decides for each friend (P-053). */
    val newLock: Boolean = false,
)

@Serializable
enum class Reachability {
    /** No call yet, or a value that a newer server added. */
    UNKNOWN,
    REACHABLE,
    NOT_REACHABLE,
}

/** @property day `2026-12-23` in UTC. The server never sends the time. */
@Serializable
data class InstanceError(val kind: InstanceErrorKind = InstanceErrorKind.UNKNOWN, val day: String)

@Serializable
enum class InstanceErrorKind {
    /** A value that a newer server added. Show a general text. */
    UNKNOWN,
    NO_CONNECTION,
    NO_DOCUMENT,
    NO_VALID_SIGNATURE,
    CLOCK_SKEW,
    NOT_ALLOWED,
    INCOMPATIBLE,
}

/** The body of `PUT /api/v1/admin/federation/mode`. */
@Serializable
data class SetFederationModeRequest(val mode: FederationMode)

/**
 * The body of `POST /api/v1/admin/federation/rules`.
 *
 * @property pattern `b.example`, or `*.b.example` for this domain and all names under it
 */
@Serializable
data class AddInstanceRuleRequest(val list: RuleList, val pattern: String)

/** The response of `GET /api/v1/admin/federation/accounts` and of the change of one account. The oldest account is first. */
@Serializable
data class AccountFederationList(val accounts: List<AccountFederation>)

@Serializable
data class AccountFederation(
    val accountId: String,
    val userName: String,
    val displayName: String,
    /** False: the friendships with other instances are paused. Friends on this instance still work. */
    val enabled: Boolean,
)

/** The body of `PUT /api/v1/admin/federation/accounts/{accountId}`. */
@Serializable
data class SetAccountFederationRequest(val enabled: Boolean)

/** The body of `POST /api/v1/admin/federation/key/rotation`. */
@Serializable
data class StartKeyRotationRequest(
    /** [InstanceKey.id]. So a second click makes no second key. */
    val keyId: String,
)

/**
 * The body of `POST /api/v1/admin/federation/key/rotation/finish`.
 *
 * Finishes a rotation without a check of the published document. The administrator confirms that other instances can load the document with
 * the new key.
 */
@Serializable
data class FinishKeyRotationRequest(
    /** [InstanceKey.nextKeyId] */
    val keyId: String,
)

/** The body of `PUT /api/v1/admin/federation/key/backup`. */
@Serializable
data class ConfirmKeyBackupRequest(
    /** The key that the administrator saved. */
    val keyId: String,
)

/** The response of `POST /api/v1/admin/federation/self-test`. */
@Serializable
data class SelfTestReport(
    val results: List<SelfTestResult>,
    /** A command for a computer in another network. */
    val outsideCommand: String,
)

@Serializable
data class SelfTestResult(
    val check: SelfTestCheck = SelfTestCheck.UNKNOWN,
    val outcome: SelfTestOutcome = SelfTestOutcome.UNKNOWN,
    /**
     * `null` for [SelfTestOutcome.OK] and [SelfTestOutcome.PRIVATE_ADDRESS]. For another outcome, `null` is a value that a newer gateway
     * added. Then show a general text.
     */
    val reason: SelfTestReason? = null,
)

/** "Self-test" in `docs/federation.md` describes the checks. */
@Serializable
enum class SelfTestCheck {
    /** A check that a newer server added. Show the outcome. */
    UNKNOWN,
    DNS,
    DOCUMENT,
    CERTIFICATE,
    HTTP2,
    SIGNED_CALL,

    /** OK is only about the host and the port of the endpoint, and not about other ports or the host of the document. */
    INTERNAL_PORT_CLOSED,
    SOURCE_ADDRESS,
    CLOCK,
    CAA_RECORD,
    WEB_APP_PRIVATE,
}

@Serializable
enum class SelfTestOutcome {
    /** A value that a newer server added. Never show it as a success. */
    UNKNOWN,
    OK,
    WARNING,
    FAILED,

    /** Not checked from outside. Never show it as a success. */
    NOT_CHECKED,

    /** The own network answers with a private address, so the check says nothing about the outside. */
    PRIVATE_ADDRESS,
}

@Serializable
enum class SelfTestReason {
    /** A value of a newer `federation` that the gateway doesn't know. Show a general text. */
    UNKNOWN,

    /** DNS has no address for the host, or it didn't answer. */
    NO_ADDRESS,

    /** DNS has an address that no other instance calls, for example `127.0.0.1`. */
    FORBIDDEN_ADDRESS,

    /** The host has more than 64 addresses. */
    TOO_MANY_ADDRESSES,

    /** No connection from inside. Many home routers don't connect the own public address. */
    NO_CONNECTION,

    /** The check didn't finish in time. */
    TIMEOUT,

    /** The check needs the address, and DNS has none that it can use. */
    DNS_NOT_OK,

    /** In the mode OFF, the instance has no public document. The host answers with HTTPS, so run the self-test again after a change of the mode. */
    MODE_OFF,

    /** The status isn't 200, for example for a redirect. */
    HTTP_STATUS,

    /** The content isn't a document of this domain. */
    DOCUMENT_NOT_VALID,

    /** The document has another key than this instance, for example an old static file. */
    OTHER_KEY,

    /** The document has another endpoint than this instance. */
    OTHER_ENDPOINT,

    /** The endpoints have no valid signature of the current key. */
    ENDPOINT_NOT_SIGNED,

    /** The certificate ended, or it isn't valid yet. */
    CERTIFICATE_EXPIRED,

    /** The certificate has another name, or no known authority signed it. */
    CERTIFICATE_NOT_VALID,

    /** The other end doesn't speak TLS 1.2 or 1.3. */
    TLS_FAILED,

    /** The endpoint doesn't accept `h2`. */
    NO_HTTP2,

    /** The call didn't reach the port for other instances of this service. */
    WRONG_SERVICE,

    /** The call reached this service, but its answer came back without the valid signature in the trailers. */
    ANSWER_NOT_SIGNED,

    /** A service answers that trusts its callers. Close this path at once. */
    INTERNAL_INTERFACE_PUBLIC,

    /** `FEDERATION_TRUSTED_PROXIES` doesn't have the address of the reverse proxy. */
    PROXY_NOT_TRUSTED,

    /** The reverse proxy doesn't send the address of its client in `X-Forwarded-For`. */
    CLIENT_NOT_NAMED,

    /** All other instances have one source address, for example the one of a tunnel. */
    SHARED_SOURCE,

    /** `FEDERATION_SOURCE_LIMITS` is `off`. */
    SOURCE_LIMITS_OFF,

    /** Another instance answered that the clocks differ by more than 5 minutes. The clock of the other instance can be the wrong one. */
    CLOCK_SKEW,

    /** A host has no CAA record. */
    NO_CAA_RECORD,

    /** The CAA record of a host names no ACME account, or it allows no authority. */
    CAA_WITHOUT_ACCOUNT,

    /** The API of the web app answers on the public address. */
    WEB_APP_PUBLIC,

    /** The answer is `UNAUTHENTICATED`. Most likely, the reverse proxy changed a header or the message. */
    REQUEST_REJECTED,
}
