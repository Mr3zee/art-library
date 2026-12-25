package io.github.mr3zee.artlibrary.gateway.admin

import io.github.mr3zee.artlibrary.api.admin.SetRegistrationModeRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.github.mr3zee.artlibrary.gateway.auth.respondInstance
import io.github.mr3zee.artlibrary.gateway.auth.withAdministrator
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.receiveJson
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.server.routing.Route
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.github.mr3zee.artlibrary.library.v1.RegistrationMode as ProtoRegistrationMode
import io.github.mr3zee.artlibrary.library.v1.SetRegistrationModeRequest as ProtoSetRegistrationModeRequest

/** Who can register. `library` checks the role a second time, in the transaction of the change. */
internal fun Route.registrationAdminRoutes(administration: AccountAdministrationService, accounts: AccountService) {
    route("/admin/registration") {
        withAdministrator {
            put {
                val mode = call.receiveJson<SetRegistrationModeRequest>().registrationMode.toProto()
                grpcCall {
                    administration.setRegistrationMode(
                        ProtoSetRegistrationModeRequest {
                            administratorId = call.accountId
                            registrationMode = mode
                        },
                    )
                }
                call.respondInstance(accounts)
            }
        }
    }
}

private fun RegistrationMode.toProto(): ProtoRegistrationMode = when (this) {
    RegistrationMode.OPEN -> ProtoRegistrationMode.OPEN
    RegistrationMode.INVITE -> ProtoRegistrationMode.INVITE
    RegistrationMode.CLOSED -> ProtoRegistrationMode.CLOSED
}
