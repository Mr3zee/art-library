package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.federation.ErrorKind
import io.github.mr3zee.artlibrary.federation.InstanceContact
import io.github.mr3zee.artlibrary.federation.fail
import io.github.mr3zee.artlibrary.federation.friends.AccountDirectory
import io.github.mr3zee.artlibrary.federation.instance.FederationMode
import io.github.mr3zee.artlibrary.federation.instance.Instance
import io.github.mr3zee.artlibrary.federation.instance.InstanceState
import io.github.mr3zee.artlibrary.federation.instance.RuleList
import io.github.mr3zee.artlibrary.federation.invalid
import io.github.mr3zee.artlibrary.federation.notFound
import io.github.mr3zee.artlibrary.federation.parseId
import io.github.mr3zee.artlibrary.federation.peers.KnownInstanceView
import io.github.mr3zee.artlibrary.federation.peers.PeerError
import io.github.mr3zee.artlibrary.friends.v1.AddInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.AddInstanceRuleResponse
import io.github.mr3zee.artlibrary.friends.v1.ConfirmKeyBackupRequest
import io.github.mr3zee.artlibrary.friends.v1.ConfirmKeyBackupResponse
import io.github.mr3zee.artlibrary.friends.v1.FinishKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.FinishKeyRotationResponse
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentRequest
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentResponse
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsRequest
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsResponse
import io.github.mr3zee.artlibrary.friends.v1.InstanceError
import io.github.mr3zee.artlibrary.friends.v1.InstanceErrorKind
import io.github.mr3zee.artlibrary.friends.v1.InstanceKey
import io.github.mr3zee.artlibrary.friends.v1.InstanceReachability
import io.github.mr3zee.artlibrary.friends.v1.InstanceRule
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettings
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettingsService
import io.github.mr3zee.artlibrary.friends.v1.KnownInstance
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

/**
 * @param contact `null` for an instance without a domain
 * @param knownInstances the domains with an active friendship of some account
 */
internal class InstanceSettingsServiceImpl(
    private val instance: Instance,
    private val accounts: AccountDirectory,
    private val contact: InstanceContact?,
    private val knownInstances: suspend () -> List<KnownInstanceView>,
) : InstanceSettingsService {
    private val ownKeys = contact?.keys

    override suspend fun getInstanceDocument(message: GetInstanceDocumentRequest): GetInstanceDocumentResponse = answer {
        if (ownKeys == null || instance.state().mode == FederationMode.OFF) notFound("This instance has no document.")
        val text = ownKeys.publicDocument()
        GetInstanceDocumentResponse { document = text }
    }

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

    override suspend fun startKeyRotation(message: StartKeyRotationRequest): StartKeyRotationResponse = settings {
        val contact = requireContact()
        if (instance.state().mode == FederationMode.OFF) {
            fail(ErrorKind.WRONG_STATE, "The rotation didn't start. In the mode \"off\", this instance has no public document. Change the mode first.")
        }
        contact.startRotation()
        instance.state()
    }.let { StartKeyRotationResponse { settings = it } }

    override suspend fun finishKeyRotation(message: FinishKeyRotationRequest): FinishKeyRotationResponse = settings {
        requireContact().confirmRotation(message.keyId)
        instance.state()
    }.let { FinishKeyRotationResponse { settings = it } }

    override suspend fun confirmKeyBackup(message: ConfirmKeyBackupRequest): ConfirmKeyBackupResponse = settings {
        requireContact().keys.confirmBackup(message.keyId)
        instance.state()
    }.let { ConfirmKeyBackupResponse { settings = it } }

    override suspend fun runSelfTest(message: RunSelfTestRequest): RunSelfTestResponse = answer {
        requireContact()
        throw GrpcStatusCode.UNIMPLEMENTED.asException("RunSelfTest isn't implemented yet.")
    }

    private fun requireContact(): InstanceContact {
        instance.requireDomain()
        return checkNotNull(contact)
    }

    private suspend fun settings(call: suspend () -> InstanceState): InstanceSettings = answer {
        val state = call()
        val ownKey = ownKeys?.view()
        val known = knownInstances()
        InstanceSettings {
            instance.domain?.let { domain = it }
            mode = state.mode.toProto()
            ownKey?.let {
                key = InstanceKey {
                    id = it.id
                    backupConfirmed = it.isSaved
                    rotationWaits = it.nextId != null
                    it.nextId?.let { id -> nextKeyId = id }
                    document = it.document
                }
            }
            knownInstances = known.map { it.toProto() }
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

private fun KnownInstanceView.toProto() = KnownInstance {
    val view = this@toProto
    domain = view.domain
    reachability = when (view.isReachable) {
        null -> InstanceReachability.UNKNOWN
        true -> InstanceReachability.REACHABLE
        false -> InstanceReachability.NOT_REACHABLE
    }
    view.lastError?.let { (error, errorDay) ->
        lastError = InstanceError {
            kind = error.toProto()
            day = errorDay.toString()
        }
    }
    newLock = view.hasNewLock
}

private fun PeerError.toProto(): InstanceErrorKind = when (this) {
    PeerError.NO_CONNECTION -> InstanceErrorKind.NO_CONNECTION
    PeerError.NO_DOCUMENT -> InstanceErrorKind.NO_DOCUMENT
    PeerError.NO_VALID_SIGNATURE -> InstanceErrorKind.NO_VALID_SIGNATURE
    PeerError.CLOCK_SKEW -> InstanceErrorKind.CLOCK_SKEW
    PeerError.NOT_ALLOWED -> InstanceErrorKind.NOT_ALLOWED
    PeerError.INCOMPATIBLE -> InstanceErrorKind.INCOMPATIBLE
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
