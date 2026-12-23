package io.github.mr3zee.artlibrary.client.federation

import io.github.mr3zee.artlibrary.api.federation.AccountFederation
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.federation.SelfTestReport
import io.github.mr3zee.artlibrary.client.GatewayException

/** Sends no request. The status tells the caller that nothing changed. */
private fun notImplemented(): Nothing =
    throw GatewayException("The HTTP client for the federation settings isn't implemented in F1b.", status = 404)

internal object HttpFederationAdminApi : FederationAdminApi {
    override suspend fun getSettings(): FederationSettings = notImplemented()
    override suspend fun setMode(mode: FederationMode): FederationSettings = notImplemented()
    override suspend fun addRule(list: RuleList, pattern: String): FederationSettings = notImplemented()
    override suspend fun removeRule(ruleId: String): FederationSettings = notImplemented()
    override suspend fun getAccounts(): List<AccountFederation> = notImplemented()
    override suspend fun setAccountEnabled(accountId: String, enabled: Boolean): List<AccountFederation> = notImplemented()
    override suspend fun rotateKey(): FederationSettings = notImplemented()
    override suspend fun confirmKeyBackup(keyId: String): FederationSettings = notImplemented()
    override suspend fun runSelfTest(): SelfTestReport = notImplemented()
}
