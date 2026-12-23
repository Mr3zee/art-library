package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.federation.friends.AccountDirectory
import io.github.mr3zee.artlibrary.federation.instance.FederationMode
import io.github.mr3zee.artlibrary.federation.instance.Instance
import io.github.mr3zee.artlibrary.federation.instance.InstanceState
import io.github.mr3zee.artlibrary.federation.instance.RuleList
import io.github.mr3zee.artlibrary.federation.invalid
import io.github.mr3zee.artlibrary.federation.notFound
import io.github.mr3zee.artlibrary.federation.parseId
import io.github.mr3zee.artlibrary.friends.v1.AddInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.AddInstanceRuleResponse
import io.github.mr3zee.artlibrary.friends.v1.ConfirmKeyBackupRequest
import io.github.mr3zee.artlibrary.friends.v1.ConfirmKeyBackupResponse
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentRequest
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentResponse
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsRequest
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsResponse
import io.github.mr3zee.artlibrary.friends.v1.InstanceRule
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettings
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettingsService
import io.github.mr3zee.artlibrary.friends.v1.ListAccountRulesRequest
import io.github.mr3zee.artlibrary.friends.v1.ListAccountRulesResponse
import io.github.mr3zee.artlibrary.friends.v1.RemoveInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.RemoveInstanceRuleResponse
import io.github.mr3zee.artlibrary.friends.v1.RunSelfTestRequest
import io.github.mr3zee.artlibrary.friends.v1.RunSelfTestResponse
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationResponse
import io.github.mr3zee.artlibrary.friends.v1.SetFederationModeRequest
import io.github.mr3zee.artlibrary.friends.v1.SetFederationModeResponse
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationResponse
import io.github.mr3zee.artlibrary.friends.v1.invoke
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import io.github.mr3zee.artlibrary.friends.v1.FederationMode as ProtoFederationMode
import io.github.mr3zee.artlibrary.friends.v1.RuleList as ProtoRuleList

internal class InstanceSettingsServiceImpl(
    private val instance: Instance,
    private val accounts: AccountDirectory,
) : InstanceSettingsService {
    /** The document has the keys of the instance, and the instance has none. */
    override suspend fun getInstanceDocument(message: GetInstanceDocumentRequest): GetInstanceDocumentResponse =
        answer { notFound("This instance has no document.") }

    override suspend fun getInstanceSettings(message: GetInstanceSettingsRequest): GetInstanceSettingsResponse =
        settings { instance.state() }.let { GetInstanceSettingsResponse { settings = it } }

    override suspend fun setFederationMode(message: SetFederationModeRequest): SetFederationModeResponse =
        settings { instance.setMode(message.mode.toCore()) }.let { SetFederationModeResponse { settings = it } }

    override suspend fun addInstanceRule(message: AddInstanceRuleRequest): AddInstanceRuleResponse =
        settings { instance.addRule(message.list.toCore(), message.pattern) }.let { AddInstanceRuleResponse { settings = it } }

    override suspend fun removeInstanceRule(message: RemoveInstanceRuleRequest): RemoveInstanceRuleResponse =
        settings { instance.removeRule(message.ruleId) }.let { RemoveInstanceRuleResponse { settings = it } }

    override suspend fun listAccountRules(message: ListAccountRulesRequest): ListAccountRulesResponse {
        val ids = instance.disabledAccounts()
        return ListAccountRulesResponse { disabledAccountIds = ids.map { it.toString() } }
    }

    override suspend fun setAccountFederation(message: SetAccountFederationRequest): SetAccountFederationResponse = answer {
        val account = parseId(message.accountId)?.let { accounts.byId(it) } ?: notFound("This account doesn't exist.")
        instance.setAccountFederation(account.id, message.enabled)
        SetAccountFederationResponse {}
    }

    // The three calls below need the key of the instance.

    override suspend fun startKeyRotation(message: StartKeyRotationRequest): StartKeyRotationResponse =
        notImplementedYet("StartKeyRotation")

    override suspend fun confirmKeyBackup(message: ConfirmKeyBackupRequest): ConfirmKeyBackupResponse =
        notImplementedYet("ConfirmKeyBackup")

    override suspend fun runSelfTest(message: RunSelfTestRequest): RunSelfTestResponse = notImplementedYet("RunSelfTest")

    private suspend fun notImplementedYet(call: String): Nothing = answer {
        instance.requireDomain()
        throw GrpcStatusCode.UNIMPLEMENTED.asException("$call isn't implemented yet.")
    }

    /**
     * An instance without a key has no key in the settings. No friendship with another instance exists, so no instance is
     * known.
     */
    private suspend fun settings(call: suspend () -> InstanceState): InstanceSettings = answer {
        val state = call()
        InstanceSettings {
            instance.domain?.let { domain = it }
            mode = state.mode.toProto()
            rules = state.rules.map { rule ->
                InstanceRule {
                    id = rule.id.toString()
                    list = rule.list.toProto()
                    pattern = rule.pattern.toString()
                }
            }
        }
    }
}

private fun ProtoFederationMode.toCore(): FederationMode = when (this) {
    ProtoFederationMode.OFF -> FederationMode.OFF
    ProtoFederationMode.OPEN -> FederationMode.OPEN
    ProtoFederationMode.ALLOWLIST -> FederationMode.ALLOWLIST
    ProtoFederationMode.UNSPECIFIED, is ProtoFederationMode.UNRECOGNIZED -> invalid("The mode is unknown.")
}

private fun FederationMode.toProto(): ProtoFederationMode = when (this) {
    FederationMode.OFF -> ProtoFederationMode.OFF
    FederationMode.OPEN -> ProtoFederationMode.OPEN
    FederationMode.ALLOWLIST -> ProtoFederationMode.ALLOWLIST
}

private fun ProtoRuleList.toCore(): RuleList = when (this) {
    ProtoRuleList.BLOCK -> RuleList.BLOCK
    ProtoRuleList.ALLOW -> RuleList.ALLOW
    ProtoRuleList.UNSPECIFIED, is ProtoRuleList.UNRECOGNIZED -> invalid("The list is unknown.")
}

private fun RuleList.toProto(): ProtoRuleList = when (this) {
    RuleList.BLOCK -> ProtoRuleList.BLOCK
    RuleList.ALLOW -> ProtoRuleList.ALLOW
}
