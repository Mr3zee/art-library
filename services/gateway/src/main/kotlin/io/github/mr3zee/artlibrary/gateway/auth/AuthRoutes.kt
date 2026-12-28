package io.github.mr3zee.artlibrary.gateway.auth

import com.google.protobuf.kotlin.toInstant
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.Invite
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.OpenedLetters
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.auth.UpdateProfileRequest
import io.github.mr3zee.artlibrary.api.auth.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.common.RequestSource
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateDisplayName
import io.github.mr3zee.artlibrary.domain.validateLetterIds
import io.github.mr3zee.artlibrary.domain.validatePassword
import io.github.mr3zee.artlibrary.domain.validateUserName
import io.github.mr3zee.artlibrary.gateway.forgetSession
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.limitPublicRequest
import io.github.mr3zee.artlibrary.gateway.limitSignOut
import io.github.mr3zee.artlibrary.gateway.orBadRequest
import io.github.mr3zee.artlibrary.gateway.passwordSource
import io.github.mr3zee.artlibrary.gateway.receiveJson
import io.github.mr3zee.artlibrary.gateway.rememberSession
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.AuthenticateRequest
import io.github.mr3zee.artlibrary.library.v1.CreateInviteRequest
import io.github.mr3zee.artlibrary.library.v1.EndSessionRequest
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.GetOpenedLettersRequest
import io.github.mr3zee.artlibrary.library.v1.RemovePasswordLetterRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.install
import io.ktor.server.plugins.bodylimit.RequestBodyLimit
import io.ktor.server.response.header
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import kotlinx.rpc.grpc.GrpcStatusCode
import io.github.mr3zee.artlibrary.library.v1.Account as ProtoAccount
import io.github.mr3zee.artlibrary.library.v1.AccountRole as ProtoAccountRole
import io.github.mr3zee.artlibrary.library.v1.ChangeOpenedLettersRequest as ProtoChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.library.v1.ChangePasswordRequest as ProtoChangePasswordRequest
import io.github.mr3zee.artlibrary.library.v1.RegisterRequest as ProtoRegisterRequest
import io.github.mr3zee.artlibrary.library.v1.RegistrationMode as ProtoRegistrationMode
import io.github.mr3zee.artlibrary.library.v1.RequestSource as ProtoRequestSource
import io.github.mr3zee.artlibrary.library.v1.UpdateProfileRequest as ProtoUpdateProfileRequest
import io.github.mr3zee.artlibrary.library.v1.UsePasswordLinkRequest as ProtoUsePasswordLinkRequest

/** Everyone can send a body to these routes, so the limit is small. */
private const val MAX_AUTH_BYTES = 16L * 1024

internal fun Route.authRoutes(accounts: AccountService, cookie: SessionCookie) {
    get("/instance") {
        call.limitPublicRequest()
        call.respondInstance(accounts)
    }
    route("/auth") {
        install(RequestBodyLimit) { bodyLimit { MAX_AUTH_BYTES } }

        post("/register") {
            call.limitPublicRequest()
            val message = call.receiveJson<RegisterRequest>().toProto(call.passwordSource())
            val codes = mapOf(
                GrpcStatusCode.PERMISSION_DENIED to ApiErrorCode.REGISTRATION_CLOSED,
                GrpcStatusCode.NOT_FOUND to ApiErrorCode.INVALID_INVITE,
                GrpcStatusCode.ALREADY_EXISTS to ApiErrorCode.USER_NAME_TAKEN,
            )
            val response = grpcCall(codes) { accounts.register(message) }
            call.rememberSession(response.sessionToken)
            cookie.set(call, response.sessionToken)
            call.respond(HttpStatusCode.Created, response.account.toApi())
        }
        post("/login") {
            call.limitPublicRequest()
            val request = call.receiveJson<LoginRequest>()
            val codes = mapOf(GrpcStatusCode.UNAUTHENTICATED to ApiErrorCode.INVALID_CREDENTIALS)
            val response = grpcCall(codes) {
                accounts.authenticate(
                    AuthenticateRequest {
                        userName = request.userName
                        password = request.password
                        source = call.passwordSource().toProto()
                    },
                )
            }
            call.rememberSession(response.sessionToken)
            cookie.set(call, response.sessionToken)
            call.respond(response.account.toApi())
        }
        // An answer never tells if the link exists or whose it is, and it starts no session.
        post("/password-link") {
            call.limitPublicRequest()
            val request = call.receiveJson<UsePasswordLinkRequest>()
            val validPassword = validatePassword(request.newPassword).orBadRequest()
            grpcCall(mapOf(GrpcStatusCode.NOT_FOUND to ApiErrorCode.INVALID_PASSWORD_LINK)) {
                accounts.usePasswordLink(
                    ProtoUsePasswordLinkRequest {
                        code = request.code
                        newPassword = validPassword
                        source = call.passwordSource().toProto()
                    },
                )
            }
            call.respond(HttpStatusCode.NoContent)
        }
        post("/logout") {
            val token = cookie.read(call)
            call.limitSignOut(token)
            if (token != null) {
                grpcCall { accounts.endSession(EndSessionRequest { sessionToken = token }) }
                call.forgetSession(token)
            }
            if (cookie.isIn(call)) {
                cookie.delete(call)
                // The next user of this browser must not find the covers of the friends.
                call.response.header("Clear-Site-Data", "\"cache\"")
            }
            call.respond(HttpStatusCode.NoContent)
        }
        withSession(accounts, cookie) { accountRoutes(accounts, cookie) }
    }
}

private fun Route.accountRoutes(accounts: AccountService, cookie: SessionCookie) {
    get("/me") {
        cookie.set(call, call.session.token)
        call.respond(call.session.account)
    }
    put("/profile") {
        val name = validateDisplayName(call.receiveJson<UpdateProfileRequest>().displayName).orBadRequest()
        val response = grpcCall {
            accounts.updateProfile(
                ProtoUpdateProfileRequest {
                    accountId = call.accountId
                    displayName = name
                },
            )
        }
        call.respond(response.account.toApi())
    }
    put("/password") {
        val request = call.receiveJson<ChangePasswordRequest>()
        val validPassword = validatePassword(request.newPassword).orBadRequest()
        grpcCall(mapOf(GrpcStatusCode.PERMISSION_DENIED to ApiErrorCode.WRONG_PASSWORD)) {
            accounts.changePassword(
                ProtoChangePasswordRequest {
                    accountId = call.accountId
                    sessionToken = call.session.token
                    currentPassword = request.currentPassword
                    newPassword = validPassword
                    source = call.passwordSource().toProto()
                },
            )
        }
        call.respond(HttpStatusCode.NoContent)
    }
    delete("/password-letter") {
        val response = grpcCall { accounts.removePasswordLetter(RemovePasswordLetterRequest { accountId = call.accountId }) }
        call.respond(response.account.toApi())
    }
    // The list belongs to the account and not to a library: a library is one room with a revision, and friends can see it. A letter hangs in each room,
    // and it can be about the password or the instance. So the calls are here, beside the letter about the password, and `AccountService` has them.
    get("/opened-letters") {
        val response = grpcCall { accounts.getOpenedLetters(GetOpenedLettersRequest { accountId = call.accountId }) }
        call.respond(OpenedLetters(response.letterIds))
    }
    post("/opened-letters") {
        val request = call.receiveJson<ChangeOpenedLettersRequest>()
        validateLetterIds(request.opened + request.gone).orBadRequest()
        val response = grpcCall {
            accounts.changeOpenedLetters(
                ProtoChangeOpenedLettersRequest {
                    accountId = call.accountId
                    opened = request.opened
                    gone = request.gone
                },
            )
        }
        call.respond(OpenedLetters(response.letterIds))
    }
    post("/invites") {
        val response = grpcCall { accounts.createInvite(CreateInviteRequest { accountId = call.accountId }) }
        call.respond(HttpStatusCode.Created, Invite(response.code, response.expiresAt.toInstant()))
    }
}

private fun RegisterRequest.toProto(requestSource: RequestSource): ProtoRegisterRequest {
    val validUserName = validateUserName(userName).orBadRequest()
    val validPassword = validatePassword(password).orBadRequest()
    val validDisplayName = validateDisplayName(displayName).orBadRequest()
    val invite = optionalText(inviteCode)
    return ProtoRegisterRequest {
        userName = validUserName
        password = validPassword
        displayName = validDisplayName
        invite?.let { inviteCode = it }
        source = requestSource.toProto()
    }
}

internal fun RequestSource.toProto(): ProtoRequestSource {
    val from = this
    return ProtoRequestSource {
        address = from.address
        site = from.site
    }
}

internal fun ProtoAccount.toApi() = Account(
    id = id,
    userName = userName,
    displayName = displayName,
    role = role.toApi(),
    passwordLinkUsedAt = if (presence.hasPasswordLinkUsedAt) passwordLinkUsedAt.toInstant() else null,
    lastPasswordLinkUseAt = if (presence.hasLastPasswordLinkUseAt) lastPasswordLinkUseAt.toInstant() else null,
)

internal fun ProtoAccountRole.toApi(): AccountRole = when (this) {
    ProtoAccountRole.MEMBER -> AccountRole.MEMBER
    ProtoAccountRole.ADMINISTRATOR -> AccountRole.ADMINISTRATOR
    ProtoAccountRole.UNSPECIFIED, is ProtoAccountRole.UNRECOGNIZED -> error("The library returned the role $this.")
}

internal suspend fun ApplicationCall.respondInstance(accounts: AccountService) {
    val info = grpcCall { accounts.getInstanceInfo(GetInstanceInfoRequest {}) }
    respond(InstanceInfo(info.name, info.registrationMode.toApi(), info.hasAccounts))
}

private fun ProtoRegistrationMode.toApi(): RegistrationMode = when (this) {
    ProtoRegistrationMode.OPEN -> RegistrationMode.OPEN
    ProtoRegistrationMode.INVITE -> RegistrationMode.INVITE
    ProtoRegistrationMode.CLOSED -> RegistrationMode.CLOSED
    ProtoRegistrationMode.UNSPECIFIED, is ProtoRegistrationMode.UNRECOGNIZED ->
        error("The library returned the registration mode $this.")
}
