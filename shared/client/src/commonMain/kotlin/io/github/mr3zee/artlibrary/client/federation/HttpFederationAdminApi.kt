package io.github.mr3zee.artlibrary.client.federation

import io.github.mr3zee.artlibrary.api.federation.AccountFederation
import io.github.mr3zee.artlibrary.api.federation.AccountFederationList
import io.github.mr3zee.artlibrary.api.federation.AddInstanceRuleRequest
import io.github.mr3zee.artlibrary.api.federation.ConfirmKeyBackupRequest
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.api.federation.FinishKeyRotationRequest
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.federation.SelfTestReport
import io.github.mr3zee.artlibrary.api.federation.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.api.federation.SetFederationModeRequest
import io.github.mr3zee.artlibrary.api.federation.StartKeyRotationRequest
import io.github.mr3zee.artlibrary.client.GatewayHttp
import io.github.mr3zee.artlibrary.client.jsonBody
import io.github.mr3zee.artlibrary.client.pathPart

internal class HttpFederationAdminApi(private val http: GatewayHttp) : FederationAdminApi {
    override suspend fun getSettings(): FederationSettings = http.get(PATH)

    override suspend fun setMode(mode: FederationMode): FederationSettings =
        http.put("$PATH/mode") { jsonBody(SetFederationModeRequest(mode)) }

    override suspend fun addRule(list: RuleList, pattern: String): FederationSettings =
        http.post("$PATH/rules") { jsonBody(AddInstanceRuleRequest(list, pattern)) }

    override suspend fun removeRule(ruleId: String): FederationSettings = http.delete("$PATH/rules/${pathPart(ruleId)}")

    override suspend fun getAccounts(): List<AccountFederation> = http.get<AccountFederationList>("$PATH/accounts").accounts

    override suspend fun setAccountEnabled(accountId: String, enabled: Boolean): List<AccountFederation> =
        http.put<AccountFederationList>("$PATH/accounts/${pathPart(accountId)}") { jsonBody(SetAccountFederationRequest(enabled)) }.accounts

    override suspend fun rotateKey(keyId: String): FederationSettings =
        http.post("$PATH/key/rotation") { jsonBody(StartKeyRotationRequest(keyId)) }

    override suspend fun finishKeyRotation(keyId: String): FederationSettings =
        http.post("$PATH/key/rotation/finish") { jsonBody(FinishKeyRotationRequest(keyId)) }

    override suspend fun confirmKeyBackup(keyId: String): FederationSettings =
        http.put("$PATH/key/backup") { jsonBody(ConfirmKeyBackupRequest(keyId)) }

    override suspend fun runSelfTest(): SelfTestReport = http.selfTest("$PATH/self-test")

    private companion object {
        const val PATH = "admin/federation"
    }
}
