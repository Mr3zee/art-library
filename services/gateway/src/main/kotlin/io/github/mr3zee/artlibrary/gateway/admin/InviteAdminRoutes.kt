package io.github.mr3zee.artlibrary.gateway.admin

import com.google.protobuf.kotlin.toInstant
import io.github.mr3zee.artlibrary.api.admin.OpenInvite
import io.github.mr3zee.artlibrary.api.admin.OpenInviteList
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.github.mr3zee.artlibrary.gateway.auth.withAdministrator
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.CancelInviteRequest
import io.github.mr3zee.artlibrary.library.v1.ListOpenInvitesRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import io.ktor.server.application.ApplicationCall
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import io.ktor.server.util.getOrFail
import io.github.mr3zee.artlibrary.library.v1.OpenInvite as ProtoOpenInvite

/** The open invites for new accounts (P-249). `library` checks the role a second time, in the transaction of the change. */
internal fun Route.inviteAdminRoutes(administration: AccountAdministrationService) {
    route("/admin/invites") {
        withAdministrator {
            get { call.respondInvites(administration) }
            delete("/{inviteId}") {
                grpcCall {
                    administration.cancelInvite(
                        CancelInviteRequest {
                            administratorId = call.accountId
                            inviteId = call.parameters.getOrFail("inviteId")
                        },
                    )
                }
                call.respondInvites(administration)
            }
        }
    }
}

private suspend fun ApplicationCall.respondInvites(administration: AccountAdministrationService) {
    val response = grpcCall { administration.listOpenInvites(ListOpenInvitesRequest { administratorId = accountId }) }
    respond(OpenInviteList(response.invites.map { it.toApi() }))
}

private fun ProtoOpenInvite.toApi() = OpenInvite(id, expiresAt.toInstant(), if (presence.hasCreatedBy) createdBy else null)
