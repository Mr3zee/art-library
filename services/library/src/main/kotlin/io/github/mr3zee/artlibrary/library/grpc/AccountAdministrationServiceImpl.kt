package io.github.mr3zee.artlibrary.library.grpc

import com.google.protobuf.kotlin.toInstant
import com.google.protobuf.kotlin.toTimestamp
import io.github.mr3zee.artlibrary.library.account.Administration
import io.github.mr3zee.artlibrary.library.account.AccountRole
import io.github.mr3zee.artlibrary.library.account.ManagedAccount
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountDeletion
import io.github.mr3zee.artlibrary.library.v1.AccountState
import io.github.mr3zee.artlibrary.library.v1.CancelInviteRequest
import io.github.mr3zee.artlibrary.library.v1.CancelInviteResponse
import io.github.mr3zee.artlibrary.library.v1.CancelPasswordLinkRequest
import io.github.mr3zee.artlibrary.library.v1.CancelPasswordLinkResponse
import io.github.mr3zee.artlibrary.library.v1.CreatePasswordLinkRequest
import io.github.mr3zee.artlibrary.library.v1.CreatePasswordLinkResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteAccountRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteAccountResponse
import io.github.mr3zee.artlibrary.library.v1.FindUsedRecordsRequest
import io.github.mr3zee.artlibrary.library.v1.FindUsedRecordsResponse
import io.github.mr3zee.artlibrary.library.v1.FinishAccountDeletionRequest
import io.github.mr3zee.artlibrary.library.v1.FinishAccountDeletionResponse
import io.github.mr3zee.artlibrary.library.v1.ListAccountDeletionsRequest
import io.github.mr3zee.artlibrary.library.v1.ListAccountDeletionsResponse
import io.github.mr3zee.artlibrary.library.v1.ListInactiveAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.ListInactiveAccountsResponse
import io.github.mr3zee.artlibrary.library.v1.ListManagedAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.ListManagedAccountsResponse
import io.github.mr3zee.artlibrary.library.v1.ListOpenInvitesRequest
import io.github.mr3zee.artlibrary.library.v1.ListOpenInvitesResponse
import io.github.mr3zee.artlibrary.library.v1.MarkAccountsSeenRequest
import io.github.mr3zee.artlibrary.library.v1.MarkAccountsSeenResponse
import io.github.mr3zee.artlibrary.library.v1.SetAccountOffRequest
import io.github.mr3zee.artlibrary.library.v1.SetAccountOffResponse
import io.github.mr3zee.artlibrary.library.v1.SetRegistrationModeRequest
import io.github.mr3zee.artlibrary.library.v1.SetRegistrationModeResponse
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.AccountRole as ProtoAccountRole
import io.github.mr3zee.artlibrary.library.v1.ManagedAccount as ProtoManagedAccount
import io.github.mr3zee.artlibrary.library.v1.OpenInvite as ProtoOpenInvite

internal class AccountAdministrationServiceImpl(private val administration: Administration) : AccountAdministrationService {
    override suspend fun listManagedAccounts(message: ListManagedAccountsRequest): ListManagedAccountsResponse = answer {
        val all = administration.list(message.administratorId)
        ListManagedAccountsResponse {
            accounts = all.accounts.map { it.toProto() }
            unfinishedDeletions = all.unfinishedDeletions
            listedAt = all.listedAt.toTimestamp()
        }
    }

    override suspend fun markAccountsSeen(message: MarkAccountsSeenRequest): MarkAccountsSeenResponse = answer {
        administration.markSeen(message.administratorId, message.seenAt.toInstant())
        MarkAccountsSeenResponse {}
    }

    override suspend fun setAccountOff(message: SetAccountOffRequest): SetAccountOffResponse = answer {
        administration.setOff(message.administratorId, message.accountId, message.off)
        SetAccountOffResponse {}
    }

    override suspend fun deleteAccount(message: DeleteAccountRequest): DeleteAccountResponse = answer {
        administration.delete(message.administratorId, message.accountId)
        DeleteAccountResponse {}
    }

    override suspend fun createPasswordLink(message: CreatePasswordLinkRequest): CreatePasswordLinkResponse = answer {
        val link = administration.createPasswordLink(message.administratorId, message.accountId)
        CreatePasswordLinkResponse {
            code = link.code
            expiresAt = link.expiresAt.toProto()
        }
    }

    override suspend fun cancelPasswordLink(message: CancelPasswordLinkRequest): CancelPasswordLinkResponse = answer {
        administration.cancelPasswordLink(message.administratorId, message.accountId)
        CancelPasswordLinkResponse {}
    }

    override suspend fun setRegistrationMode(message: SetRegistrationModeRequest): SetRegistrationModeResponse = answer {
        administration.setRegistrationMode(message.administratorId, message.registrationMode.toCore())
        SetRegistrationModeResponse {}
    }

    override suspend fun listOpenInvites(message: ListOpenInvitesRequest): ListOpenInvitesResponse = answer {
        val open = administration.openInvites(message.administratorId)
        ListOpenInvitesResponse {
            invites = open.map { invite ->
                ProtoOpenInvite {
                    id = invite.id.toString()
                    expiresAt = invite.expiresAt.toProto()
                    invite.createdBy?.let { createdBy = it }
                }
            }
        }
    }

    override suspend fun cancelInvite(message: CancelInviteRequest): CancelInviteResponse = answer {
        administration.cancelInvite(message.administratorId, message.inviteId)
        CancelInviteResponse {}
    }

    override suspend fun listInactiveAccounts(message: ListInactiveAccountsRequest): ListInactiveAccountsResponse = answer {
        val ids = administration.inactiveAccounts()
        ListInactiveAccountsResponse { accountIds = ids.map { it.toString() } }
    }

    override suspend fun listAccountDeletions(message: ListAccountDeletionsRequest): ListAccountDeletionsResponse = answer {
        val open = administration.deletions()
        ListAccountDeletionsResponse {
            deletions = open.map {
                AccountDeletion {
                    accountId = it.accountId.toString()
                    userName = it.userName
                }
            }
        }
    }

    override suspend fun findUsedRecords(message: FindUsedRecordsRequest): FindUsedRecordsResponse = answer {
        val used = administration.usedRecords(message.recordIds)
        FindUsedRecordsResponse { usedRecordIds = used.map { it.toString() } }
    }

    override suspend fun finishAccountDeletion(message: FinishAccountDeletionRequest): FinishAccountDeletionResponse = answer {
        administration.finishDeletion(message.accountId)
        FinishAccountDeletionResponse {}
    }
}

private fun ManagedAccount.toProto() = ProtoManagedAccount {
    val account = this@toProto
    id = account.id.toString()
    userName = account.userName
    displayName = account.displayName
    role = when (account.role) {
        AccountRole.MEMBER -> ProtoAccountRole.MEMBER
        AccountRole.ADMINISTRATOR -> ProtoAccountRole.ADMINISTRATOR
    }
    state = if (account.isOff) AccountState.OFF else AccountState.ACTIVE
    createdAt = account.createdAt.toProto()
    account.passwordLinkExpiresAt?.let { passwordLinkExpiresAt = it.toProto() }
    new = account.isNew
}
