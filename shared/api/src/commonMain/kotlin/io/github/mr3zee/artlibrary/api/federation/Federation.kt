package io.github.mr3zee.artlibrary.api.federation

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
)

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

/**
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
    /** A technical detail in English, for example the address in DNS. */
    val detail: String? = null,
)

/** "Self-test" in `docs/federation.md` describes the checks. */
@Serializable
enum class SelfTestCheck {
    /** A check that a newer server added. Show the outcome and the detail. */
    UNKNOWN,
    DNS,
    DOCUMENT,
    CERTIFICATE,
    HTTP2,
    SIGNED_CALL,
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
