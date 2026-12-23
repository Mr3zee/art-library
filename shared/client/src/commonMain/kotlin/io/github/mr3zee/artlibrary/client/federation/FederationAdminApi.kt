package io.github.mr3zee.artlibrary.client.federation

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.federation.AccountFederation
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.federation.SelfTestReport

/**
 * The contact with other instances, for the administrator. Each function fails with [ApiErrorCode.FORBIDDEN] for another
 * account. Without a domain, a function that needs one fails with [ApiErrorCode.CONFLICT].
 */
interface FederationAdminApi {
    suspend fun getSettings(): FederationSettings

    /** A change pauses or continues friendships and never ends one. Needs a domain, except for [FederationMode.OFF]. */
    suspend fun setMode(mode: FederationMode): FederationSettings

    /** @param pattern `b.example`, or `*.b.example` for this domain and all names under it */
    suspend fun addRule(list: RuleList, pattern: String): FederationSettings

    suspend fun removeRule(ruleId: String): FederationSettings

    suspend fun getAccounts(): List<AccountFederation>

    /** Off pauses the friendships of the account with other instances. */
    suspend fun setAccountEnabled(accountId: String, enabled: Boolean): List<AccountFederation>

    /**
     * Makes a new key. A second call during a rotation only checks the document of the domain. Needs a domain, and fails with
     * [ApiErrorCode.CONFLICT] in the mode [FederationMode.OFF].
     *
     * @param keyId `InstanceKey.id`. Fails with [ApiErrorCode.CONFLICT] for another one, for example when another call already made a new key.
     */
    suspend fun rotateKey(keyId: String): FederationSettings

    /**
     * Finishes a rotation that waits, without a check of the document. When other instances can't load the document with the new key, all
     * contact with them stops until they can.
     *
     * @param keyId `InstanceKey.nextKeyId`. Fails with [ApiErrorCode.CONFLICT] for another one, or when no rotation waits.
     */
    suspend fun finishKeyRotation(keyId: String): FederationSettings

    /** @param keyId the key that the administrator saved. Fails with [ApiErrorCode.CONFLICT] for another one. */
    suspend fun confirmKeyBackup(keyId: String): FederationSettings

    /**
     * Takes up to 30 seconds. Needs a domain. Fails with [ApiErrorCode.TOO_MANY_REQUESTS] while another self-test runs, and after 5
     * self-tests in 10 minutes.
     */
    suspend fun runSelfTest(): SelfTestReport
}
