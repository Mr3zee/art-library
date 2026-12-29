package io.github.mr3zee.artlibrary.gateway.admin

import com.google.protobuf.kotlin.toInstant
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.api.federation.InstanceError
import io.github.mr3zee.artlibrary.api.federation.InstanceErrorKind
import io.github.mr3zee.artlibrary.api.federation.InstanceKey
import io.github.mr3zee.artlibrary.api.federation.InstanceRule
import io.github.mr3zee.artlibrary.api.federation.KnownInstance
import io.github.mr3zee.artlibrary.api.federation.ProxyState
import io.github.mr3zee.artlibrary.api.federation.Reachability
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.federation.SelfTestCheck
import io.github.mr3zee.artlibrary.api.federation.SelfTestOutcome
import io.github.mr3zee.artlibrary.api.federation.SelfTestReason
import io.github.mr3zee.artlibrary.api.federation.SelfTestReport
import io.github.mr3zee.artlibrary.api.federation.SelfTestResult
import io.github.mr3zee.artlibrary.friends.v1.InstanceReachability
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettings
import io.github.mr3zee.artlibrary.friends.v1.RunSelfTestResponse
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.gateway.badRequest
import io.github.mr3zee.artlibrary.friends.v1.FederationMode as ProtoFederationMode
import io.github.mr3zee.artlibrary.friends.v1.InstanceErrorKind as ProtoInstanceErrorKind
import io.github.mr3zee.artlibrary.friends.v1.InstanceKey as ProtoInstanceKey
import io.github.mr3zee.artlibrary.friends.v1.KnownInstance as ProtoKnownInstance
import io.github.mr3zee.artlibrary.friends.v1.RuleList as ProtoRuleList
import io.github.mr3zee.artlibrary.friends.v1.SelfTestCheck as ProtoSelfTestCheck
import io.github.mr3zee.artlibrary.friends.v1.SelfTestOutcome as ProtoSelfTestOutcome
import io.github.mr3zee.artlibrary.friends.v1.SelfTestReason as ProtoSelfTestReason

internal fun InstanceSettings.toApi(proxy: ProxyState) = FederationSettings(
    domain = domain.takeIf { presence.hasDomain },
    mode = mode.toApi(),
    key = key.takeIf { presence.hasKey }?.toApi(),
    rules = rules.map { InstanceRule(it.id, it.list.toApi(), it.pattern) },
    knownInstances = knownInstances.map { it.toApi() },
    endpoint = endpoint.takeIf { presence.hasEndpoint },
    endpointsVersion = endpointsVersion.takeIf { presence.hasEndpointsVersion },
    ownKeyRejectedSince = ownKeyRejectedSince.takeIf { presence.hasOwnKeyRejectedSince },
    proxy = proxy,
)

private fun ProtoInstanceKey.toApi() = InstanceKey(
    id = id,
    backupConfirmed = backupConfirmed,
    rotationWaits = rotationWaits,
    document = document,
    nextKeyId = nextKeyId.takeIf { presence.hasNextKeyId },
    currentSince = currentSince.toInstant(),
)

private fun ProtoKnownInstance.toApi() = KnownInstance(
    domain = domain,
    reachability = when (val state = reachability) {
        InstanceReachability.UNKNOWN -> Reachability.UNKNOWN
        InstanceReachability.REACHABLE -> Reachability.REACHABLE
        InstanceReachability.NOT_REACHABLE -> Reachability.NOT_REACHABLE
        InstanceReachability.UNSPECIFIED, is InstanceReachability.UNRECOGNIZED -> unknown(state)
    },
    lastError = lastError.takeIf { presence.hasLastError }?.let { InstanceError(it.kind.toApi(), it.day) },
    newLock = newLock,
)

internal fun RunSelfTestResponse.toApi() = SelfTestReport(
    results = results.map { result ->
        SelfTestResult(result.check.toApi(), result.outcome.toApi(), result.reason.takeIf { result.presence.hasReason }?.toApi())
    },
    outsideCommand = outsideCommand,
)

internal fun FederationMode.toProto(): ProtoFederationMode = when (this) {
    FederationMode.OFF -> ProtoFederationMode.OFF
    FederationMode.OPEN -> ProtoFederationMode.OPEN
    FederationMode.ALLOWLIST -> ProtoFederationMode.ALLOWLIST
    FederationMode.UNKNOWN -> badRequest("The mode is unknown.")
}

internal fun RuleList.toProto(): ProtoRuleList = when (this) {
    RuleList.BLOCK -> ProtoRuleList.BLOCK
    RuleList.ALLOW -> ProtoRuleList.ALLOW
    RuleList.UNKNOWN -> badRequest("The list is unknown.")
}

/** Both services have the same release, so this is a bug. */
private fun unknown(value: Any): Nothing = error("The federation service returned $value.")

private fun ProtoFederationMode.toApi(): FederationMode = when (this) {
    ProtoFederationMode.OFF -> FederationMode.OFF
    ProtoFederationMode.OPEN -> FederationMode.OPEN
    ProtoFederationMode.ALLOWLIST -> FederationMode.ALLOWLIST
    ProtoFederationMode.UNSPECIFIED, is ProtoFederationMode.UNRECOGNIZED -> unknown(this)
}

private fun ProtoRuleList.toApi(): RuleList = when (this) {
    ProtoRuleList.BLOCK -> RuleList.BLOCK
    ProtoRuleList.ALLOW -> RuleList.ALLOW
    ProtoRuleList.UNSPECIFIED, is ProtoRuleList.UNRECOGNIZED -> unknown(this)
}

private fun ProtoInstanceErrorKind.toApi(): InstanceErrorKind = when (this) {
    ProtoInstanceErrorKind.NO_CONNECTION -> InstanceErrorKind.NO_CONNECTION
    ProtoInstanceErrorKind.NO_DOCUMENT -> InstanceErrorKind.NO_DOCUMENT
    ProtoInstanceErrorKind.NO_VALID_SIGNATURE -> InstanceErrorKind.NO_VALID_SIGNATURE
    ProtoInstanceErrorKind.CLOCK_SKEW -> InstanceErrorKind.CLOCK_SKEW
    ProtoInstanceErrorKind.NOT_ALLOWED -> InstanceErrorKind.NOT_ALLOWED
    ProtoInstanceErrorKind.INCOMPATIBLE -> InstanceErrorKind.INCOMPATIBLE
    ProtoInstanceErrorKind.UNSPECIFIED, is ProtoInstanceErrorKind.UNRECOGNIZED -> unknown(this)
}

private fun ProtoSelfTestCheck.toApi(): SelfTestCheck = when (this) {
    ProtoSelfTestCheck.DNS -> SelfTestCheck.DNS
    ProtoSelfTestCheck.DOCUMENT -> SelfTestCheck.DOCUMENT
    ProtoSelfTestCheck.CERTIFICATE -> SelfTestCheck.CERTIFICATE
    ProtoSelfTestCheck.HTTP2 -> SelfTestCheck.HTTP2
    ProtoSelfTestCheck.SIGNED_CALL -> SelfTestCheck.SIGNED_CALL
    ProtoSelfTestCheck.INTERNAL_PORT_CLOSED -> SelfTestCheck.INTERNAL_PORT_CLOSED
    ProtoSelfTestCheck.SOURCE_ADDRESS -> SelfTestCheck.SOURCE_ADDRESS
    ProtoSelfTestCheck.CLOCK -> SelfTestCheck.CLOCK
    ProtoSelfTestCheck.CAA_RECORD -> SelfTestCheck.CAA_RECORD
    ProtoSelfTestCheck.WEB_APP_PRIVATE -> SelfTestCheck.WEB_APP_PRIVATE
    ProtoSelfTestCheck.UNSPECIFIED, is ProtoSelfTestCheck.UNRECOGNIZED -> unknown(this)
}

private fun ProtoSelfTestOutcome.toApi(): SelfTestOutcome = when (this) {
    ProtoSelfTestOutcome.OK -> SelfTestOutcome.OK
    ProtoSelfTestOutcome.WARNING -> SelfTestOutcome.WARNING
    ProtoSelfTestOutcome.FAILED -> SelfTestOutcome.FAILED
    ProtoSelfTestOutcome.NOT_CHECKED -> SelfTestOutcome.NOT_CHECKED
    ProtoSelfTestOutcome.PRIVATE_ADDRESS -> SelfTestOutcome.PRIVATE_ADDRESS
    ProtoSelfTestOutcome.UNSPECIFIED, is ProtoSelfTestOutcome.UNRECOGNIZED -> unknown(this)
}

private fun ProtoSelfTestReason.toApi(): SelfTestReason = when (this) {
    ProtoSelfTestReason.NO_ADDRESS -> SelfTestReason.NO_ADDRESS
    ProtoSelfTestReason.FORBIDDEN_ADDRESS -> SelfTestReason.FORBIDDEN_ADDRESS
    ProtoSelfTestReason.TOO_MANY_ADDRESSES -> SelfTestReason.TOO_MANY_ADDRESSES
    ProtoSelfTestReason.NO_CONNECTION -> SelfTestReason.NO_CONNECTION
    ProtoSelfTestReason.TIMEOUT -> SelfTestReason.TIMEOUT
    ProtoSelfTestReason.DNS_NOT_OK -> SelfTestReason.DNS_NOT_OK
    ProtoSelfTestReason.MODE_OFF -> SelfTestReason.MODE_OFF
    ProtoSelfTestReason.HTTP_STATUS -> SelfTestReason.HTTP_STATUS
    ProtoSelfTestReason.DOCUMENT_NOT_VALID -> SelfTestReason.DOCUMENT_NOT_VALID
    ProtoSelfTestReason.OTHER_KEY -> SelfTestReason.OTHER_KEY
    ProtoSelfTestReason.OTHER_ENDPOINT -> SelfTestReason.OTHER_ENDPOINT
    ProtoSelfTestReason.ENDPOINT_NOT_SIGNED -> SelfTestReason.ENDPOINT_NOT_SIGNED
    ProtoSelfTestReason.CERTIFICATE_EXPIRED -> SelfTestReason.CERTIFICATE_EXPIRED
    ProtoSelfTestReason.CERTIFICATE_NOT_VALID -> SelfTestReason.CERTIFICATE_NOT_VALID
    ProtoSelfTestReason.TLS_FAILED -> SelfTestReason.TLS_FAILED
    ProtoSelfTestReason.NO_HTTP2 -> SelfTestReason.NO_HTTP2
    ProtoSelfTestReason.WRONG_SERVICE -> SelfTestReason.WRONG_SERVICE
    ProtoSelfTestReason.ANSWER_NOT_SIGNED -> SelfTestReason.ANSWER_NOT_SIGNED
    ProtoSelfTestReason.INTERNAL_INTERFACE_PUBLIC -> SelfTestReason.INTERNAL_INTERFACE_PUBLIC
    ProtoSelfTestReason.PROXY_NOT_TRUSTED -> SelfTestReason.PROXY_NOT_TRUSTED
    ProtoSelfTestReason.CLIENT_NOT_NAMED -> SelfTestReason.CLIENT_NOT_NAMED
    ProtoSelfTestReason.SHARED_SOURCE -> SelfTestReason.SHARED_SOURCE
    ProtoSelfTestReason.SOURCE_LIMITS_OFF -> SelfTestReason.SOURCE_LIMITS_OFF
    ProtoSelfTestReason.CLOCK_SKEW -> SelfTestReason.CLOCK_SKEW
    ProtoSelfTestReason.NO_CAA_RECORD -> SelfTestReason.NO_CAA_RECORD
    ProtoSelfTestReason.CAA_WITHOUT_ACCOUNT -> SelfTestReason.CAA_WITHOUT_ACCOUNT
    ProtoSelfTestReason.WEB_APP_PUBLIC -> SelfTestReason.WEB_APP_PUBLIC
    ProtoSelfTestReason.REQUEST_REJECTED -> SelfTestReason.REQUEST_REJECTED
    ProtoSelfTestReason.UNSPECIFIED, is ProtoSelfTestReason.UNRECOGNIZED -> unknown(this)
}
