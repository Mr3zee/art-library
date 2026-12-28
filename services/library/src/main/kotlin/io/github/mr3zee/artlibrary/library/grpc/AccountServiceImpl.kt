package io.github.mr3zee.artlibrary.library.grpc

import io.github.mr3zee.artlibrary.common.RequestSource
import io.github.mr3zee.artlibrary.library.account.AccountKey
import io.github.mr3zee.artlibrary.library.account.Accounts
import io.github.mr3zee.artlibrary.library.account.OpenedLetters
import io.github.mr3zee.artlibrary.library.invalid
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.AuthenticateRequest
import io.github.mr3zee.artlibrary.library.v1.AuthenticateResponse
import io.github.mr3zee.artlibrary.library.v1.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.library.v1.ChangeOpenedLettersResponse
import io.github.mr3zee.artlibrary.library.v1.ChangePasswordRequest
import io.github.mr3zee.artlibrary.library.v1.ChangePasswordResponse
import io.github.mr3zee.artlibrary.library.v1.CreateInviteRequest
import io.github.mr3zee.artlibrary.library.v1.CreateInviteResponse
import io.github.mr3zee.artlibrary.library.v1.EndSessionRequest
import io.github.mr3zee.artlibrary.library.v1.EndSessionResponse
import io.github.mr3zee.artlibrary.library.v1.FindAccountRequest
import io.github.mr3zee.artlibrary.library.v1.FindAccountResponse
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoResponse
import io.github.mr3zee.artlibrary.library.v1.GetOpenedLettersRequest
import io.github.mr3zee.artlibrary.library.v1.GetOpenedLettersResponse
import io.github.mr3zee.artlibrary.library.v1.ListAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.ListAccountsResponse
import io.github.mr3zee.artlibrary.library.v1.RegisterRequest
import io.github.mr3zee.artlibrary.library.v1.RegisterResponse
import io.github.mr3zee.artlibrary.library.v1.RequestSource as ProtoRequestSource
import io.github.mr3zee.artlibrary.library.v1.RemovePasswordLetterRequest
import io.github.mr3zee.artlibrary.library.v1.RemovePasswordLetterResponse
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionRequest
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionResponse
import io.github.mr3zee.artlibrary.library.v1.UpdateProfileRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateProfileResponse
import io.github.mr3zee.artlibrary.library.v1.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.library.v1.UsePasswordLinkResponse
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence

internal class AccountServiceImpl(private val accounts: Accounts, private val openedLetters: OpenedLetters) : AccountService {
    override suspend fun getInstanceInfo(message: GetInstanceInfoRequest): GetInstanceInfoResponse = answer {
        val info = accounts.instanceInfo()
        GetInstanceInfoResponse {
            name = info.name
            registrationMode = info.registrationMode.toProto()
            hasAccounts = info.hasAccounts
            wings = info.wings.map { it.toProto() }
        }
    }

    override suspend fun register(message: RegisterRequest): RegisterResponse = answer {
        val signedIn = accounts.register(
            userName = message.userName,
            password = message.password,
            displayName = message.displayName,
            inviteCode = if (message.presence.hasInviteCode) message.inviteCode else null,
            source = if (message.presence.hasSource) message.source.toSource() else RequestSource.UNKNOWN,
        )
        RegisterResponse {
            account = signedIn.account.toProto(isForOwner = true)
            sessionToken = signedIn.token
        }
    }

    override suspend fun createInvite(message: CreateInviteRequest): CreateInviteResponse = answer {
        val invite = accounts.createInvite(message.accountId)
        CreateInviteResponse {
            code = invite.code
            expiresAt = invite.expiresAt.toProto()
        }
    }

    override suspend fun authenticate(message: AuthenticateRequest): AuthenticateResponse = answer {
        val signedIn = accounts.authenticate(
            userName = message.userName,
            password = message.password,
            source = if (message.presence.hasSource) message.source.toSource() else RequestSource.UNKNOWN,
        )
        AuthenticateResponse {
            account = signedIn.account.toProto(isForOwner = true)
            sessionToken = signedIn.token
        }
    }

    override suspend fun resolveSession(message: ResolveSessionRequest): ResolveSessionResponse = answer {
        val resolved = accounts.resolveSession(
            token = message.sessionToken,
            source = if (message.presence.hasSource) message.source.toSource() else RequestSource.UNKNOWN,
        )
        ResolveSessionResponse { account = resolved.toProto(isForOwner = true) }
    }

    override suspend fun endSession(message: EndSessionRequest): EndSessionResponse = answer {
        accounts.endSession(message.sessionToken)
        EndSessionResponse {}
    }

    override suspend fun updateProfile(message: UpdateProfileRequest): UpdateProfileResponse = answer {
        val updated = accounts.updateProfile(message.accountId, message.displayName)
        UpdateProfileResponse { account = updated.toProto(isForOwner = true) }
    }

    override suspend fun changePassword(message: ChangePasswordRequest): ChangePasswordResponse = answer {
        accounts.changePassword(
            accountId = message.accountId,
            token = message.sessionToken,
            currentPassword = message.currentPassword,
            newPassword = message.newPassword,
            source = if (message.presence.hasSource) message.source.toSource() else RequestSource.UNKNOWN,
        )
        ChangePasswordResponse {}
    }

    override suspend fun usePasswordLink(message: UsePasswordLinkRequest): UsePasswordLinkResponse = answer {
        accounts.usePasswordLink(
            code = message.code,
            newPassword = message.newPassword,
            source = if (message.presence.hasSource) message.source.toSource() else RequestSource.UNKNOWN,
        )
        UsePasswordLinkResponse {}
    }

    override suspend fun removePasswordLetter(message: RemovePasswordLetterRequest): RemovePasswordLetterResponse = answer {
        val updated = accounts.removePasswordLetter(message.accountId)
        RemovePasswordLetterResponse { account = updated.toProto(isForOwner = true) }
    }

    override suspend fun getOpenedLetters(message: GetOpenedLettersRequest): GetOpenedLettersResponse = answer {
        val ids = openedLetters.all(message.accountId)
        GetOpenedLettersResponse { letterIds = ids }
    }

    override suspend fun changeOpenedLetters(message: ChangeOpenedLettersRequest): ChangeOpenedLettersResponse = answer {
        val ids = openedLetters.change(message.accountId, message.opened, message.gone)
        ChangeOpenedLettersResponse { letterIds = ids }
    }

    override suspend fun findAccount(message: FindAccountRequest): FindAccountResponse = answer {
        val key = when (val key = message.key) {
            is FindAccountRequest.Key.UserName -> AccountKey.UserName(key.value)
            is FindAccountRequest.Key.AccountId -> AccountKey.Id(key.value)
            null -> invalid("The request has no key.")
        }
        val found = accounts.find(key)
        FindAccountResponse { account = found.toProto() }
    }

    override suspend fun listAccounts(message: ListAccountsRequest): ListAccountsResponse = answer {
        val all = accounts.list(message.accountId)
        ListAccountsResponse { this.accounts = all.map { it.toProto() } }
    }
}

private fun ProtoRequestSource.toSource(): RequestSource =
    if (address.isBlank() || site.isBlank()) RequestSource.UNKNOWN else RequestSource(address, site)
