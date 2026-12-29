package io.github.mr3zee.artlibrary.gateway.admin

import com.google.protobuf.kotlin.toInstant
import com.google.protobuf.kotlin.toTimestamp
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.admin.ManagedAccount
import io.github.mr3zee.artlibrary.api.admin.ManagedAccountList
import io.github.mr3zee.artlibrary.api.admin.SeenAccountsRequest
import io.github.mr3zee.artlibrary.api.admin.NewPasswordLink
import io.github.mr3zee.artlibrary.api.admin.SetAccountStateRequest
import io.github.mr3zee.artlibrary.domain.PasswordLink
import io.github.mr3zee.artlibrary.gateway.ApiException
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.github.mr3zee.artlibrary.gateway.auth.toApi
import io.github.mr3zee.artlibrary.gateway.auth.withAdministrator
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.receiveJson
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.CancelPasswordLinkRequest
import io.github.mr3zee.artlibrary.library.v1.CreatePasswordLinkRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteAccountRequest
import io.github.mr3zee.artlibrary.library.v1.ListManagedAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.MarkAccountsSeenRequest
import io.github.mr3zee.artlibrary.library.v1.SetAccountOffRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.ApplicationCall
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.util.getOrFail
import io.github.mr3zee.artlibrary.library.v1.AccountState as ProtoAccountState
import io.github.mr3zee.artlibrary.library.v1.ManagedAccount as ProtoManagedAccount

/** The accounts of the instance. `library` checks the role a second time, in the transaction of the change. */
internal fun Route.accountAdminRoutes(administration: AccountAdministrationService, publicUrl: String) {
    route("/admin/accounts") {
        withAdministrator {
            get { call.respondAccounts(administration) }
            put("/seen") {
                val time = call.receiveJson<SeenAccountsRequest>().seenAt
                grpcCall {
                    administration.markAccountsSeen(
                        MarkAccountsSeenRequest {
                            administratorId = call.accountId
                            seenAt = time.toTimestamp()
                        },
                    )
                }
                call.respondAccounts(administration)
            }
            put("/{accountId}/state") {
                val isOff = when (call.receiveJson<SetAccountStateRequest>().state) {
                    AccountState.ACTIVE -> false
                    AccountState.OFF -> true
                    AccountState.UNKNOWN -> throw ApiException(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST, "The state is unknown.")
                }
                grpcCall {
                    administration.setAccountOff(
                        SetAccountOffRequest {
                            administratorId = call.accountId
                            accountId = call.managedId
                            off = isOff
                        },
                    )
                }
                call.respondAccounts(administration)
            }
            delete("/{accountId}") {
                grpcCall {
                    administration.deleteAccount(
                        DeleteAccountRequest {
                            administratorId = call.accountId
                            accountId = call.managedId
                        },
                    )
                }
                call.respondAccounts(administration)
            }
            post("/{accountId}/password-link") {
                val created = grpcCall {
                    administration.createPasswordLink(
                        CreatePasswordLinkRequest {
                            administratorId = call.accountId
                            accountId = call.managedId
                        },
                    )
                }
                val link = PasswordLink(created.code).toText(publicUrl)
                call.respond(HttpStatusCode.Created, NewPasswordLink(link, created.expiresAt.toInstant()))
            }
            delete("/{accountId}/password-link") {
                grpcCall {
                    administration.cancelPasswordLink(
                        CancelPasswordLinkRequest {
                            administratorId = call.accountId
                            accountId = call.managedId
                        },
                    )
                }
                call.respondAccounts(administration)
            }
        }
    }
}

/** The account that the administrator changes. `accountId` is the one of the session. */
private val ApplicationCall.managedId: String get() = parameters.getOrFail("accountId")

private suspend fun ApplicationCall.respondAccounts(administration: AccountAdministrationService) {
    val response = grpcCall { administration.listManagedAccounts(ListManagedAccountsRequest { administratorId = accountId }) }
    respond(ManagedAccountList(response.accounts.map { it.toApi() }, response.listedAt.toInstant(), response.unfinishedDeletions))
}

private fun ProtoManagedAccount.toApi() = ManagedAccount(
    id = id,
    userName = userName,
    displayName = displayName,
    role = role.toApi(),
    state = when (val state = state) {
        ProtoAccountState.ACTIVE -> AccountState.ACTIVE
        ProtoAccountState.OFF -> AccountState.OFF
        ProtoAccountState.UNSPECIFIED, is ProtoAccountState.UNRECOGNIZED -> error("The library returned the state $state.")
    },
    createdAt = createdAt.toInstant(),
    passwordLinkExpiresAt = if (presence.hasPasswordLinkExpiresAt) passwordLinkExpiresAt.toInstant() else null,
    isNew = new,
)
