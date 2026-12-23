package io.github.mr3zee.artlibrary.gateway.admin

import io.github.mr3zee.artlibrary.api.federation.AccountFederation
import io.github.mr3zee.artlibrary.api.federation.AccountFederationList
import io.github.mr3zee.artlibrary.api.federation.AddInstanceRuleRequest
import io.github.mr3zee.artlibrary.api.federation.ConfirmKeyBackupRequest
import io.github.mr3zee.artlibrary.api.federation.FinishKeyRotationRequest
import io.github.mr3zee.artlibrary.api.federation.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.api.federation.SetFederationModeRequest
import io.github.mr3zee.artlibrary.api.federation.StartKeyRotationRequest
import io.github.mr3zee.artlibrary.domain.DomainPattern
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsRequest
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettings
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettingsService
import io.github.mr3zee.artlibrary.friends.v1.ListAccountRulesRequest
import io.github.mr3zee.artlibrary.friends.v1.RemoveInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.RunSelfTestRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.github.mr3zee.artlibrary.gateway.auth.withAdministrator
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.orBadRequest
import io.github.mr3zee.artlibrary.gateway.proxyState
import io.github.mr3zee.artlibrary.gateway.receiveJson
import io.github.mr3zee.artlibrary.gateway.setRequestLimit
import io.github.mr3zee.artlibrary.gateway.timeLimits
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.ListAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.server.application.application
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.RoutingContext
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.util.getOrFail
import kotlin.time.Duration.Companion.seconds
import io.github.mr3zee.artlibrary.friends.v1.AddInstanceRuleRequest as ProtoAddInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.ConfirmKeyBackupRequest as ProtoConfirmKeyBackupRequest
import io.github.mr3zee.artlibrary.friends.v1.FinishKeyRotationRequest as ProtoFinishKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest as ProtoSetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.SetFederationModeRequest as ProtoSetFederationModeRequest
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationRequest as ProtoStartKeyRotationRequest

/**
 * The contact with other instances. `federation` doesn't know the roles, so only [withAdministrator] protects these calls. Each route must
 * be inside it.
 */
internal fun Route.federationAdminRoutes(settings: InstanceSettingsService, accounts: AccountService) {
    route("/admin/federation") {
        withAdministrator {
            get { respondSettings { settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings } }
            put("/mode") {
                val newMode = call.receiveJson<SetFederationModeRequest>().mode.toProto()
                respondSettings { settings.setFederationMode(ProtoSetFederationModeRequest { mode = newMode }).settings }
            }
            post("/rules") {
                val request = call.receiveJson<AddInstanceRuleRequest>()
                val newList = request.list.toProto()
                val newPattern = DomainPattern.parse(request.pattern).orBadRequest().toString()
                respondSettings {
                    settings.addInstanceRule(
                        ProtoAddInstanceRuleRequest {
                            list = newList
                            pattern = newPattern
                        },
                    ).settings
                }
            }
            delete("/rules/{ruleId}") {
                val id = call.parameters.getOrFail("ruleId")
                respondSettings { settings.removeInstanceRule(RemoveInstanceRuleRequest { ruleId = id }).settings }
            }

            get("/accounts") { respondAccounts(settings, accounts) }
            put("/accounts/{accountId}") {
                val isEnabled = call.receiveJson<SetAccountFederationRequest>().enabled
                val id = call.parameters.getOrFail("accountId")
                grpcCall {
                    settings.setAccountFederation(
                        ProtoSetAccountFederationRequest {
                            accountId = id
                            enabled = isEnabled
                        },
                    )
                }
                respondAccounts(settings, accounts)
            }

            post("/key/rotation") {
                val id = call.receiveJson<StartKeyRotationRequest>().keyId
                respondSettings { settings.startKeyRotation(ProtoStartKeyRotationRequest { keyId = id }).settings }
            }
            post("/key/rotation/finish") {
                val id = call.receiveJson<FinishKeyRotationRequest>().keyId
                respondSettings { settings.finishKeyRotation(ProtoFinishKeyRotationRequest { keyId = id }).settings }
            }
            put("/key/backup") {
                val id = call.receiveJson<ConfirmKeyBackupRequest>().keyId
                respondSettings { settings.confirmKeyBackup(ProtoConfirmKeyBackupRequest { keyId = id }).settings }
            }

            post("/self-test") {
                setRequestLimit(call.application.timeLimits.selfTest)
                call.respond(grpcCall(timeout = 30.seconds) { settings.runSelfTest(RunSelfTestRequest {}) }.toApi())
            }
        }
    }
}

private suspend fun RoutingContext.respondSettings(change: suspend () -> InstanceSettings) =
    call.respond(grpcCall { change() }.toApi(call.proxyState))

private suspend fun RoutingContext.respondAccounts(settings: InstanceSettingsService, accounts: AccountService) {
    val all = grpcCall { accounts.listAccounts(ListAccountsRequest { accountId = call.accountId }) }.accounts
    val disabled = grpcCall { settings.listAccountRules(ListAccountRulesRequest {}) }.disabledAccountIds.toSet()
    call.respond(AccountFederationList(all.map { AccountFederation(it.id, it.userName, it.displayName, enabled = it.id !in disabled) }))
}
