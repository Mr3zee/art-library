package io.github.mr3zee.artlibrary.gateway.conformance

import com.google.protobuf.kotlin.toInstant
import com.google.protobuf.kotlin.toTimestamp
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode as ApiRegistrationMode
import io.github.mr3zee.artlibrary.api.books.BookBatch
import io.github.mr3zee.artlibrary.api.books.BookBatchResultState
import io.github.mr3zee.artlibrary.api.books.BookBatchState
import io.github.mr3zee.artlibrary.api.books.BookCandidate
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.FinishOpinionRequest
import io.github.mr3zee.artlibrary.api.library.CratedBook
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.CutStatus as ApiCutStatus
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.ItemTray
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.OldShelf as ApiOldShelf
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.Wings
import io.github.mr3zee.artlibrary.catalog.v1.CancelIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.CancelIsbnBatchResponse
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Cover
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualEditionResponse
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.EditionCandidate
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsResponse
import io.github.mr3zee.artlibrary.catalog.v1.GetIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetIsbnBatchResponse
import io.github.mr3zee.artlibrary.catalog.v1.ImportEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.ImportEditionResponse
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatch
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchResult
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchResultState
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchState
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchSummary
import io.github.mr3zee.artlibrary.catalog.v1.ListIsbnBatchesRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListIsbnBatchesResponse
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnResponse
import io.github.mr3zee.artlibrary.catalog.v1.ManualEdition
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.SearchEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.SearchEditionsResponse
import io.github.mr3zee.artlibrary.catalog.v1.StartIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.StartIsbnBatchResponse
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualEditionResponse
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.asRefusal
import io.github.mr3zee.artlibrary.domain.ItemKind as DomainItemKind
import io.github.mr3zee.artlibrary.domain.Wing as DomainWing
import io.github.mr3zee.artlibrary.domain.wingOf
import io.github.mr3zee.artlibrary.gateway.covers.coverChunk
import io.github.mr3zee.artlibrary.gateway.covers.coverHeader
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.Account
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountRole
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.AccountState
import io.github.mr3zee.artlibrary.library.v1.AddItemRequest
import io.github.mr3zee.artlibrary.library.v1.AddItemResponse
import io.github.mr3zee.artlibrary.library.v1.AddExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.AddExperienceResponse
import io.github.mr3zee.artlibrary.library.v1.AuthenticateRequest
import io.github.mr3zee.artlibrary.library.v1.AuthenticateResponse
import io.github.mr3zee.artlibrary.library.v1.BookFormat
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.CancelInviteRequest
import io.github.mr3zee.artlibrary.library.v1.CancelInviteResponse
import io.github.mr3zee.artlibrary.library.v1.CancelPasswordLinkRequest
import io.github.mr3zee.artlibrary.library.v1.CancelPasswordLinkResponse
import io.github.mr3zee.artlibrary.library.v1.Cart
import io.github.mr3zee.artlibrary.library.v1.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.library.v1.ChangeOpenedLettersResponse
import io.github.mr3zee.artlibrary.library.v1.ChangePasswordRequest
import io.github.mr3zee.artlibrary.library.v1.ChangePasswordResponse
import io.github.mr3zee.artlibrary.library.v1.Crate
import io.github.mr3zee.artlibrary.library.v1.CratedItem
import io.github.mr3zee.artlibrary.library.v1.CreateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.CreateCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.CreateInviteRequest
import io.github.mr3zee.artlibrary.library.v1.CreateInviteResponse
import io.github.mr3zee.artlibrary.library.v1.CreatePasswordLinkRequest
import io.github.mr3zee.artlibrary.library.v1.CreatePasswordLinkResponse
import io.github.mr3zee.artlibrary.library.v1.CreateShelfRequest
import io.github.mr3zee.artlibrary.library.v1.CreateShelfResponse
import io.github.mr3zee.artlibrary.library.v1.CrossOutExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.CrossOutExperienceResponse
import io.github.mr3zee.artlibrary.library.v1.CrossedOutKind
import io.github.mr3zee.artlibrary.library.v1.CrossedOutLine
import io.github.mr3zee.artlibrary.library.v1.GetOpenedLettersRequest
import io.github.mr3zee.artlibrary.library.v1.GetOpenedLettersResponse
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.ListWingsRequest
import io.github.mr3zee.artlibrary.library.v1.ListWingsResponse
import io.github.mr3zee.artlibrary.library.v1.OpenWingRequest
import io.github.mr3zee.artlibrary.library.v1.OpenWingResponse
import io.github.mr3zee.artlibrary.library.v1.OpenedWing
import io.github.mr3zee.artlibrary.library.v1.ReorderWingsRequest
import io.github.mr3zee.artlibrary.library.v1.ReorderWingsResponse
import io.github.mr3zee.artlibrary.library.v1.RestoreLineRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreLineResponse
import io.github.mr3zee.artlibrary.library.v1.RubOutLineRequest
import io.github.mr3zee.artlibrary.library.v1.RubOutLineResponse
import io.github.mr3zee.artlibrary.library.v1.CustomStatus
import io.github.mr3zee.artlibrary.library.v1.CustomStatuses
import io.github.mr3zee.artlibrary.library.v1.CutStatus
import io.github.mr3zee.artlibrary.library.v1.CutStatuses
import io.github.mr3zee.artlibrary.library.v1.DeleteAccountRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteAccountResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteCutStatusRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteCutStatusResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteOldShelfRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteOldShelfResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteShelfRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteShelfResponse
import io.github.mr3zee.artlibrary.library.v1.EmptyCrateRequest
import io.github.mr3zee.artlibrary.library.v1.EmptyCrateResponse
import io.github.mr3zee.artlibrary.library.v1.EndSessionRequest
import io.github.mr3zee.artlibrary.library.v1.EndSessionResponse
import io.github.mr3zee.artlibrary.library.v1.FindAccountRequest
import io.github.mr3zee.artlibrary.library.v1.FindAccountResponse
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoResponse
import io.github.mr3zee.artlibrary.library.v1.GetLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.GetLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.InCrate
import io.github.mr3zee.artlibrary.library.v1.Item
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.ListAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.ListAccountsResponse
import io.github.mr3zee.artlibrary.library.v1.ListManagedAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.ListManagedAccountsResponse
import io.github.mr3zee.artlibrary.library.v1.ListOpenInvitesRequest
import io.github.mr3zee.artlibrary.library.v1.ListOpenInvitesResponse
import io.github.mr3zee.artlibrary.library.v1.OpenInvite
import io.github.mr3zee.artlibrary.library.v1.ManagedAccount
import io.github.mr3zee.artlibrary.library.v1.MoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.MoveItemResponse
import io.github.mr3zee.artlibrary.library.v1.MoveShelfRequest
import io.github.mr3zee.artlibrary.library.v1.MoveShelfResponse
import io.github.mr3zee.artlibrary.library.v1.OldShelf
import io.github.mr3zee.artlibrary.library.v1.OldShelves
import io.github.mr3zee.artlibrary.library.v1.OnCart
import io.github.mr3zee.artlibrary.library.v1.Opinion
import io.github.mr3zee.artlibrary.library.v1.Place
import io.github.mr3zee.artlibrary.library.v1.PutInCrateRequest
import io.github.mr3zee.artlibrary.library.v1.PutInCrateResponse
import io.github.mr3zee.artlibrary.gateway.library.toApi
import io.github.mr3zee.artlibrary.gateway.library.toProto
import io.github.mr3zee.artlibrary.gateway.library.toUncheckedProto
import io.github.mr3zee.artlibrary.library.v1.Experience
import io.github.mr3zee.artlibrary.library.v1.SeasonProgress
import io.github.mr3zee.artlibrary.library.v1.ExperienceContent
import io.github.mr3zee.artlibrary.library.v1.RegisterRequest
import io.github.mr3zee.artlibrary.library.v1.RegisterResponse
import io.github.mr3zee.artlibrary.library.v1.RegistrationMode
import io.github.mr3zee.artlibrary.library.v1.RemoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.RemoveItemResponse
import io.github.mr3zee.artlibrary.library.v1.RemovePasswordLetterRequest
import io.github.mr3zee.artlibrary.library.v1.RemovePasswordLetterResponse
import io.github.mr3zee.artlibrary.library.v1.RenameShelfRequest
import io.github.mr3zee.artlibrary.library.v1.RenameShelfResponse
import io.github.mr3zee.artlibrary.library.v1.ReorderShelfRequest
import io.github.mr3zee.artlibrary.library.v1.ReorderShelfResponse
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionRequest
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionResponse
import io.github.mr3zee.artlibrary.library.v1.RestoreCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.RestoreShelfOrderRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreShelfOrderResponse
import io.github.mr3zee.artlibrary.library.v1.RestoreShelfRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreShelfResponse
import io.github.mr3zee.artlibrary.library.v1.MarkAccountsSeenRequest
import io.github.mr3zee.artlibrary.library.v1.MarkAccountsSeenResponse
import io.github.mr3zee.artlibrary.library.v1.SetAccountOffRequest
import io.github.mr3zee.artlibrary.library.v1.SetAccountOffResponse
import io.github.mr3zee.artlibrary.library.v1.SetFormatRequest
import io.github.mr3zee.artlibrary.library.v1.SetFormatResponse
import io.github.mr3zee.artlibrary.library.v1.SetOpinionRequest
import io.github.mr3zee.artlibrary.library.v1.SetOpinionResponse
import io.github.mr3zee.artlibrary.library.v1.SetPrivateNotesRequest
import io.github.mr3zee.artlibrary.library.v1.SetPrivateNotesResponse
import io.github.mr3zee.artlibrary.library.v1.SetRegistrationModeRequest
import io.github.mr3zee.artlibrary.library.v1.SetRegistrationModeResponse
import io.github.mr3zee.artlibrary.library.v1.SetStatusRequest
import io.github.mr3zee.artlibrary.library.v1.SetStatusResponse
import io.github.mr3zee.artlibrary.library.v1.Shelf
import io.github.mr3zee.artlibrary.library.v1.ShelfOrder
import io.github.mr3zee.artlibrary.library.v1.Target
import io.github.mr3zee.artlibrary.library.v1.UpdateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.UpdateProfileRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateProfileResponse
import io.github.mr3zee.artlibrary.library.v1.UpdateExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateExperienceResponse
import io.github.mr3zee.artlibrary.library.v1.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.library.v1.UsePasswordLinkResponse
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import kotlin.test.assertEquals
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import io.github.mr3zee.artlibrary.api.admin.AccountState as ApiAccountState
import io.github.mr3zee.artlibrary.api.admin.ManagedAccount as ApiManagedAccount
import io.github.mr3zee.artlibrary.api.auth.Account as ApiAccount
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest as ApiChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest as ApiRegisterRequest
import io.github.mr3zee.artlibrary.api.auth.ChangeOpenedLettersRequest as ApiChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.api.auth.UsePasswordLinkRequest as ApiUsePasswordLinkRequest
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind as ApiCrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CustomStatus as ApiCustomStatus
import io.github.mr3zee.artlibrary.api.library.Delivery as ApiDelivery
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState as ApiDeliveryLineState
import io.github.mr3zee.artlibrary.api.library.LibraryChange as ApiLibraryChange
import io.github.mr3zee.artlibrary.api.library.LineResult
import io.github.mr3zee.artlibrary.api.library.Opinion as ApiOpinion
import io.github.mr3zee.artlibrary.api.library.SettledLine
import io.github.mr3zee.artlibrary.api.library.Shelf as ApiShelf
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryRequest as ApiTakeRequest
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
import io.github.mr3zee.artlibrary.domain.BookFormat as DomainBookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus as DomainBuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.BringBackDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.BringBackDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.CreateDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.CreateDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.Delivery
import io.github.mr3zee.artlibrary.library.v1.DeliveryLine
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineChange
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineResult
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineState
import io.github.mr3zee.artlibrary.library.v1.DeliveryOrder
import io.github.mr3zee.artlibrary.library.v1.DropDeliveryLinesRequest
import io.github.mr3zee.artlibrary.library.v1.DropDeliveryLinesResponse
import io.github.mr3zee.artlibrary.library.v1.FinishDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.FinishDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.PostponeDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.PostponeDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.SettleDeliveryLinesRequest
import io.github.mr3zee.artlibrary.library.v1.SettleDeliveryLinesResponse
import io.github.mr3zee.artlibrary.library.v1.StopDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.StopDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.TakeFromDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.TakeFromDeliveryResponse

/**
 * The gRPC services on top of [memory], which has the rules. The services only convert messages, and they have
 * their own conversion, so that an error in the gateway doesn't cancel itself out.
 *
 * [memory] has one session, so the services accept only the last token.
 */
internal class MemoryServices(private val memory: InMemoryGateway) {
    private var tokenCount = 0
    private var token: String? = null
    private val editions = mutableMapOf<String, BookEdition>()
    private val coverContents = mutableMapOf<String, Pair<String, ByteArray>>()

    private fun newToken(): String = "secret/$tokenCount+=".also {
        tokenCount++
        token = it
    }

    private suspend fun checkAccount(id: String) = assertEquals(memory.auth.me().id, id)

    val accounts: AccountService = object : AccountService {
        override suspend fun getInstanceInfo(message: GetInstanceInfoRequest) = call {
            val info = memory.auth.instance()
            GetInstanceInfoResponse {
                name = info.name
                registrationMode = RegistrationMode.entries.single { it.toString() == info.registrationMode.name }
                hasAccounts = info.hasAccounts
                wings = memory.openWings.map { it.toProto() }
            }
        }

        override suspend fun register(message: RegisterRequest) = call {
            val result = memory.auth.register(
                ApiRegisterRequest(
                    message.userName,
                    message.password,
                    message.displayName,
                    message.inviteCode.takeIf { message.presence.hasInviteCode },
                ),
            )
            RegisterResponse {
                account = result.toProto()
                sessionToken = newToken()
            }
        }

        override suspend fun authenticate(message: AuthenticateRequest) = call {
            val result = memory.auth.login(LoginRequest(message.userName, message.password))
            AuthenticateResponse {
                account = result.toProto()
                sessionToken = newToken()
            }
        }

        override suspend fun resolveSession(message: ResolveSessionRequest) = call {
            checkToken(message.sessionToken)
            val result = memory.auth.me()
            ResolveSessionResponse { account = result.toProto() }
        }

        override suspend fun endSession(message: EndSessionRequest) = call {
            if (message.sessionToken == token) {
                token = null
                memory.auth.logout()
            }
            EndSessionResponse {}
        }

        override suspend fun updateProfile(message: UpdateProfileRequest) = call {
            checkAccount(message.accountId)
            val result = memory.auth.updateProfile(message.displayName)
            UpdateProfileResponse { account = result.toProto() }
        }

        override suspend fun changePassword(message: ChangePasswordRequest) = call {
            checkAccount(message.accountId)
            checkToken(message.sessionToken)
            memory.auth.changePassword(ApiChangePasswordRequest(message.currentPassword, message.newPassword))
            ChangePasswordResponse {}
        }

        override suspend fun createInvite(message: CreateInviteRequest) = call {
            checkAccount(message.accountId)
            val invite = memory.auth.createInvite()
            CreateInviteResponse {
                code = invite.code
                expiresAt = invite.expiresAt.toTimestamp()
            }
        }

        override suspend fun usePasswordLink(message: UsePasswordLinkRequest) = call {
            memory.auth.usePasswordLink(ApiUsePasswordLinkRequest(message.code, message.newPassword))
            UsePasswordLinkResponse {}
        }

        override suspend fun removePasswordLetter(message: RemovePasswordLetterRequest) = call {
            checkAccount(message.accountId)
            val result = memory.auth.removePasswordLetter()
            RemovePasswordLetterResponse { account = result.toProto() }
        }

        override suspend fun getOpenedLetters(message: GetOpenedLettersRequest) = call {
            checkAccount(message.accountId)
            val result = memory.auth.openedLetters()
            GetOpenedLettersResponse { letterIds = result.ids }
        }

        override suspend fun changeOpenedLetters(message: ChangeOpenedLettersRequest) = call {
            checkAccount(message.accountId)
            val result = memory.auth.changeOpenedLetters(ApiChangeOpenedLettersRequest(message.opened, message.gone))
            ChangeOpenedLettersResponse { letterIds = result.ids }
        }

        private fun checkToken(sessionToken: String) {
            if (sessionToken != token) throw GrpcStatusCode.UNAUTHENTICATED.asException("The session ended.")
        }

        // The gateway has no route that calls them yet.
        override suspend fun findAccount(message: FindAccountRequest): FindAccountResponse =
            throw GrpcStatusCode.UNIMPLEMENTED.asException()

        override suspend fun listAccounts(message: ListAccountsRequest): ListAccountsResponse =
            throw GrpcStatusCode.UNIMPLEMENTED.asException()
    }

    val administration: AccountAdministrationService = object : AccountAdministrationService by unused() {
        private val api = memory.accounts

        override suspend fun listManagedAccounts(message: ListManagedAccountsRequest) = call {
            checkAccount(message.administratorId)
            val list = api.getAccounts()
            ListManagedAccountsResponse {
                accounts = list.accounts.map { it.toProto() }
                unfinishedDeletions = list.unfinishedDeletions
                listedAt = list.listedAt.toTimestamp()
            }
        }

        override suspend fun markAccountsSeen(message: MarkAccountsSeenRequest) = call {
            checkAccount(message.administratorId)
            val _ = api.markSeen(message.seenAt.toInstant())
            MarkAccountsSeenResponse {}
        }

        override suspend fun setAccountOff(message: SetAccountOffRequest) = call {
            checkAccount(message.administratorId)
            val _ = api.setState(message.accountId, if (message.off) ApiAccountState.OFF else ApiAccountState.ACTIVE)
            SetAccountOffResponse {}
        }

        override suspend fun deleteAccount(message: DeleteAccountRequest) = call {
            checkAccount(message.administratorId)
            val _ = api.delete(message.accountId)
            DeleteAccountResponse {}
        }

        override suspend fun createPasswordLink(message: CreatePasswordLinkRequest) = call {
            checkAccount(message.administratorId)
            val link = api.createPasswordLink(message.accountId)
            CreatePasswordLinkResponse {
                code = link.link.substringAfter("#code=")
                expiresAt = link.expiresAt.toTimestamp()
            }
        }

        override suspend fun setRegistrationMode(message: SetRegistrationModeRequest) = call {
            checkAccount(message.administratorId)
            val _ = api.setRegistrationMode(ApiRegistrationMode.valueOf(message.registrationMode.toString()))
            SetRegistrationModeResponse {}
        }

        override suspend fun listOpenInvites(message: ListOpenInvitesRequest) = call {
            checkAccount(message.administratorId)
            val open = api.getInvites().invites
            ListOpenInvitesResponse {
                invites = open.map { invite ->
                    OpenInvite {
                        id = invite.id
                        expiresAt = invite.expiresAt.toTimestamp()
                        invite.createdBy?.let { createdBy = it }
                    }
                }
            }
        }

        override suspend fun cancelInvite(message: CancelInviteRequest) = call {
            checkAccount(message.administratorId)
            val _ = api.cancelInvite(message.inviteId)
            CancelInviteResponse {}
        }

        override suspend fun cancelPasswordLink(message: CancelPasswordLinkRequest) = call {
            checkAccount(message.administratorId)
            val _ = api.cancelPasswordLink(message.accountId)
            CancelPasswordLinkResponse {}
        }
    }

    val library: LibraryService = object : LibraryService by unused() {
        // For the calls with an ID. The memory finds the wing.
        private val api = memory.library(DomainWing.BOOKS)

        private fun wing(wing: Wing) = memory.library(DomainWing.valueOf(wing.toString()))

        private suspend fun <T> wings(accountId: String, change: suspend () -> Wings, answer: (opened: List<OpenedWing>, openable: List<Wing>) -> T): T = call {
            checkAccount(accountId)
            val result = change()
            answer(result.opened.map { OpenedWing { wing = it.toProto() } }, result.openable.map { it.toProto() })
        }

        override suspend fun listWings(message: ListWingsRequest) = wings(message.accountId, { memory.wings.getWings() }) { opened, openable ->
            ListWingsResponse {
                wings = opened
                openableWings = openable
            }
        }

        override suspend fun openWing(message: OpenWingRequest) =
            wings(message.accountId, { memory.wings.openWing(DomainWing.valueOf(message.wing.toString())) }) { opened, openable ->
                OpenWingResponse {
                    wings = opened
                    openableWings = openable
                }
            }

        override suspend fun reorderWings(message: ReorderWingsRequest) =
            wings(message.accountId, { memory.wings.reorderWings(message.wings.map { DomainWing.valueOf(it.toString()) }) }) { opened, openable ->
                ReorderWingsResponse {
                    wings = opened
                    openableWings = openable
                }
            }

        override suspend fun getLibrary(message: GetLibraryRequest) = call {
            checkAccount(message.accountId)
            val library = wing(message.wing).getLibrary()
            library.editions.forEach { editions[it.id] = it }
            GetLibraryResponse {
                shelves = library.shelves.map { it.toProto() }
                cart = Cart { itemIds = library.cart; trays = library.cartTrays }
                items = library.items.map { it.toProto() }
                customStatuses = CustomStatuses { statuses = library.customStatuses.map { it.toProto() } }
                revision = library.revision
                accountId = message.accountId
                crate = library.crate.toProto()
                oldShelves = library.oldShelves.toOldShelves()
                cutStatuses = library.cutStatuses.toCutStatuses()
                deliveries = library.deliveries.map { it.toProto() }
                wing = message.wing
            }
        }

        override suspend fun putInCrate(message: PutInCrateRequest) =
            change(message.accountId) { api.putInCrate(message.itemId, message.expectedCrateIds) }.let { PutInCrateResponse { change = it } }

        override suspend fun emptyCrate(message: EmptyCrateRequest) =
            change(message.accountId) { api.emptyCrate(message.itemIds) }.let { EmptyCrateResponse { change = it } }

        override suspend fun addItem(message: AddItemRequest) = call {
            checkAccount(message.accountId)
            val result = wing(wingOf(DomainItemKind.valueOf(message.kind.toString())).toProto()).addItem(message.recordId, message.target.toApi())
            AddItemResponse {
                itemId = result.itemId
                change = result.change.toProto()
            }
        }

        override suspend fun moveItem(message: MoveItemRequest) =
            change(message.accountId) { api.moveItem(message.itemId, message.target.toApi()) }
                .let { MoveItemResponse { change = it } }

        override suspend fun reorderShelf(message: ReorderShelfRequest) =
            change(message.accountId) { api.reorderShelf(message.shelfId, message.itemIds) }
                .let { ReorderShelfResponse { change = it } }

        override suspend fun removeItem(message: RemoveItemRequest) =
            change(message.accountId) { api.removeItem(message.itemId) }.let { RemoveItemResponse { change = it } }

        override suspend fun setStatus(message: SetStatusRequest) =
            change(message.accountId) { api.setStatus(message.itemId, message.status.toApi()) }
                .let { SetStatusResponse { change = it } }

        override suspend fun setFormat(message: SetFormatRequest) = change(message.accountId) {
            val format = if (message.presence.hasFormat) DomainBookFormat.valueOf(message.format.toString()) else null
            api.setFormat(message.itemId, format)
        }.let { SetFormatResponse { change = it } }

        override suspend fun setOpinion(message: SetOpinionRequest) = change(message.accountId) {
            val opinion = message.opinion.toApi()
            val shown = if (message.presence.hasShown) message.shown.toApi() else null
            api.setOpinion(message.itemId, OpinionRequest(opinion.ratingQuarters, opinion.review, shown), message.season.takeIf { message.presence.hasSeason })
        }.let { SetOpinionResponse { change = it } }

        override suspend fun setPrivateNotes(message: SetPrivateNotesRequest) = change(message.accountId) {
            api.setPrivateNotes(
                message.itemId,
                PrivateNotesRequest(message.privateNotes.takeIf { message.presence.hasPrivateNotes }, message.shown.takeIf { message.presence.hasShown }),
            )
        }.let { SetPrivateNotesResponse { change = it } }

        override suspend fun addExperience(message: AddExperienceRequest) = call {
            checkAccount(message.accountId)
            val season = message.season.takeIf { message.presence.hasSeason }
            val result = if (message.endsOpinion) {
                val seen = if (message.presence.hasShownOpinion) message.shownOpinion.toApi() else null
                api.finishOpinion(message.itemId, FinishOpinionRequest(message.content.toApi(), seen), season)
            } else api.addRead(message.itemId, message.content.toApi(), season)
            AddExperienceResponse {
                experienceId = result.readId
                change = result.change.toProto()
            }
        }

        override suspend fun updateExperience(message: UpdateExperienceRequest) =
            change(message.accountId) { api.updateRead(message.experienceId, UpdateReadRequest(message.content.toApi(), message.shown.toApi())) }
                .let { UpdateExperienceResponse { change = it } }

        override suspend fun crossOutExperience(message: CrossOutExperienceRequest) =
            change(message.accountId) { api.crossOutRead(message.experienceId) }.let { CrossOutExperienceResponse { change = it } }

        override suspend fun restoreLine(message: RestoreLineRequest) =
            change(message.accountId) { api.restoreLine(message.lineId) }.let { RestoreLineResponse { change = it } }

        override suspend fun rubOutLine(message: RubOutLineRequest) =
            change(message.accountId) { api.rubOutLine(message.lineId) }.let { RubOutLineResponse { change = it } }

        override suspend fun createShelf(message: CreateShelfRequest) = call {
            checkAccount(message.accountId)
            val result = wing(message.wing).createShelf(message.name, message.index)
            CreateShelfResponse {
                shelfId = result.shelfId
                change = result.change.toProto()
            }
        }

        override suspend fun renameShelf(message: RenameShelfRequest) =
            change(message.accountId) { api.renameShelf(message.shelfId, message.name) }
                .let { RenameShelfResponse { change = it } }

        override suspend fun moveShelf(message: MoveShelfRequest) =
            change(message.accountId) { api.moveShelf(message.shelfId, message.index) }
                .let { MoveShelfResponse { change = it } }

        override suspend fun deleteShelf(message: DeleteShelfRequest) = change(message.accountId) {
            val target = message.moveItemsToShelfId.takeIf { message.presence.hasMoveItemsToShelfId }
            api.deleteShelf(message.shelfId, target, message.expectedOldShelfIds)
        }.let { DeleteShelfResponse { change = it } }

        override suspend fun restoreShelf(message: RestoreShelfRequest) = change(message.accountId) {
            api.restoreShelf(message.oldShelfId, message.index.takeIf { message.presence.hasIndex }, message.expectedOldShelfIds)
        }.let { RestoreShelfResponse { change = it } }

        override suspend fun deleteOldShelf(message: DeleteOldShelfRequest) =
            change(message.accountId) { api.deleteOldShelf(message.oldShelfId, message.expectedOldShelfIds) }
                .let { DeleteOldShelfResponse { change = it } }

        override suspend fun restoreShelfOrder(message: RestoreShelfOrderRequest) =
            change(message.accountId) { api.restoreShelfOrder(message.shelfId) }.let { RestoreShelfOrderResponse { change = it } }

        override suspend fun createCustomStatus(message: CreateCustomStatusRequest) = call {
            checkAccount(message.accountId)
            val result = wing(message.wing).createCustomStatus(CustomStatusRequest(message.name, message.color))
            CreateCustomStatusResponse {
                statusId = result.statusId
                change = result.change.toProto()
            }
        }

        override suspend fun updateCustomStatus(message: UpdateCustomStatusRequest) = change(message.accountId) {
            api.updateCustomStatus(message.statusId, CustomStatusRequest(message.name, message.color))
        }.let { UpdateCustomStatusResponse { change = it } }

        override suspend fun deleteCustomStatus(message: DeleteCustomStatusRequest) = change(message.accountId) {
            api.deleteCustomStatus(
                message.statusId, DomainBuiltInStatus.valueOf(message.replacement.toString()), message.expectedCutStatusIds,
            )
        }.let { DeleteCustomStatusResponse { change = it } }

        override suspend fun restoreCustomStatus(message: RestoreCustomStatusRequest) =
            change(message.accountId) { api.restoreCustomStatus(message.cutStatusId, message.expectedCutStatusIds) }
                .let { RestoreCustomStatusResponse { change = it } }

        override suspend fun deleteCutStatus(message: DeleteCutStatusRequest) =
            change(message.accountId) { api.deleteCutStatus(message.cutStatusId, message.expectedCutStatusIds) }
                .let { DeleteCutStatusResponse { change = it } }

        override suspend fun createDelivery(message: CreateDeliveryRequest) = call {
            checkAccount(message.accountId)
            val result = wing(message.wing).createDelivery(message.key, message.lines)
            CreateDeliveryResponse {
                deliveryId = result.deliveryId
                change = result.change.toProto()
            }
        }

        override suspend fun settleDeliveryLines(message: SettleDeliveryLinesRequest) =
            change(message.accountId) { api.settleDelivery(message.deliveryId, message.changes.map { it.toApi() }) }
                .let { SettleDeliveryLinesResponse { change = it } }

        override suspend fun takeFromDelivery(message: TakeFromDeliveryRequest) = call {
            checkAccount(message.accountId)
            val request = ApiTakeRequest(message.lineIds, message.target.toApi(), message.trays, message.canComeBack)
            val result = api.takeFromDelivery(message.deliveryId, request)
            TakeFromDeliveryResponse {
                change = result.change.toProto()
                skippedLineIds = result.skippedLineIds
            }
        }

        override suspend fun dropDeliveryLines(message: DropDeliveryLinesRequest) =
            change(message.accountId) { api.dropDeliveryLines(message.deliveryId, message.lineIds) }.let { DropDeliveryLinesResponse { change = it } }

        override suspend fun stopDelivery(message: StopDeliveryRequest) =
            change(message.accountId) { api.stopDelivery(message.deliveryId) }.let { StopDeliveryResponse { change = it } }

        override suspend fun postponeDelivery(message: PostponeDeliveryRequest) =
            change(message.accountId) { api.postponeDelivery(message.deliveryId) }.let { PostponeDeliveryResponse { change = it } }

        override suspend fun bringBackDelivery(message: BringBackDeliveryRequest) =
            change(message.accountId) { api.bringBackDelivery(message.deliveryId) }.let { BringBackDeliveryResponse { change = it } }

        override suspend fun finishDelivery(message: FinishDeliveryRequest) =
            change(message.accountId) { api.finishDelivery(message.deliveryId) }.let { FinishDeliveryResponse { change = it } }

        private suspend fun change(accountId: String, change: suspend () -> ApiLibraryChange): LibraryChange = call {
            checkAccount(accountId)
            change().toProto()
        }
    }

    val records = MemoryRecords(memory.records, ::checkAccount)

    // The gateway doesn't call the functions for the deletion of an account.
    val catalog: CatalogService = object : CatalogService by unused() {
        private val api = memory.books

        private suspend fun edition(result: suspend () -> BookEdition): Edition = call {
            result().also { editions[it.id] = it }.toProto()
        }

        override suspend fun lookupByIsbn(message: LookupByIsbnRequest) =
            edition { api.lookup(message.isbn) }.let { LookupByIsbnResponse { edition = it } }

        override suspend fun searchEditions(message: SearchEditionsRequest) = call {
            val result = api.search(message.query, message.limit)
            SearchEditionsResponse { candidates = result.map { it.toProto() } }
        }

        override suspend fun importEdition(message: ImportEditionRequest) = edition {
            api.importBook(ImportBookRequest(BookSource.valueOf(message.source.toString()), message.sourceKey))
        }.let { ImportEditionResponse { edition = it } }

        override suspend fun createManualEdition(message: CreateManualEditionRequest) = edition {
            checkAccount(message.createdByAccountId)
            api.createManual(message.edition.toApi())
        }.let { CreateManualEditionResponse { edition = it } }

        override suspend fun updateManualEdition(message: UpdateManualEditionRequest) = edition {
            checkAccount(message.accountId)
            api.updateManual(message.editionId, message.edition.toApi())
        }.let { UpdateManualEditionResponse { edition = it } }

        override suspend fun getEditions(message: GetEditionsRequest) = GetEditionsResponse {
            editions = message.ids.mapNotNull { this@MemoryServices.editions[it]?.toProto() }
            missingIds = message.ids.filter { it !in this@MemoryServices.editions }
        }

        override suspend fun uploadCover(message: UploadCoverRequest) = call {
            val content = message.content.toByteArray()
            val result = api.uploadCover(content, message.contentType)
            coverContents[result.key] = message.contentType to content
            UploadCoverResponse { cover = result.toProto() }
        }

        private fun BookBatchState.toProto() = when (this) {
            BookBatchState.RUNNING -> IsbnBatchState.RUNNING
            BookBatchState.FINISHED -> IsbnBatchState.FINISHED
            BookBatchState.CANCELED -> IsbnBatchState.CANCELED
            BookBatchState.UNKNOWN -> error("Unknown state")
        }

        private suspend fun batch(accountId: String, result: suspend () -> BookBatch): IsbnBatch = call {
            checkAccount(accountId)
            val batch = result()
            for (found in batch.results) found.edition?.let { editions[it.id] = it }
            IsbnBatch {
                id = batch.id
                state = batch.state.toProto()
                cursor = checkNotNull(batch.cursor)
                coversSettled = batch.coversSettled
                results = batch.results.map { result ->
                    IsbnBatchResult {
                        isbn13 = result.isbn13
                        state = when (result.state) {
                            BookBatchResultState.PENDING -> IsbnBatchResultState.PENDING
                            BookBatchResultState.FOUND -> IsbnBatchResultState.FOUND
                            BookBatchResultState.NOT_FOUND -> IsbnBatchResultState.NOT_FOUND
                            BookBatchResultState.UNAVAILABLE -> IsbnBatchResultState.UNAVAILABLE
                            BookBatchResultState.CANCELED -> IsbnBatchResultState.CANCELED
                            BookBatchResultState.UNKNOWN -> error("Unknown state")
                        }
                        result.edition?.let { edition = it.toProto() }
                    }
                }
            }
        }

        override suspend fun startIsbnBatch(message: StartIsbnBatchRequest) =
            batch(message.accountId) { api.startBatch(message.isbns, message.key.takeIf { message.presence.hasKey }) }.let { StartIsbnBatchResponse { batch = it } }

        override suspend fun getIsbnBatch(message: GetIsbnBatchRequest) =
            batch(message.accountId) { api.getBatch(message.batchId, message.cursor.takeIf { message.presence.hasCursor }) }.let { GetIsbnBatchResponse { batch = it } }

        override suspend fun cancelIsbnBatch(message: CancelIsbnBatchRequest) =
            batch(message.accountId) { api.cancelBatch(message.batchId) }.let { CancelIsbnBatchResponse { batch = it } }

        override suspend fun listIsbnBatches(message: ListIsbnBatchesRequest) = call {
            checkAccount(message.accountId)
            val found = api.listBatches()
            ListIsbnBatchesResponse {
                batches = found.map { batch ->
                    IsbnBatchSummary {
                        id = batch.id
                        state = batch.state.toProto()
                        startedAt = batch.startedAt.toTimestamp()
                        resultCount = batch.resultCount
                        pendingCount = batch.pendingCount
                        coversSettled = batch.coversSettled
                    }
                }
            }
        }

        override fun readCover(message: ReadCoverRequest): Flow<ReadCoverResponse> = flow {
            val (type, content) = coverContents[message.coverKey]
                ?: throw GrpcStatusCode.NOT_FOUND.asException("No cover has this key.")
            emit(coverHeader(content.size.toLong(), type))
            for (start in content.indices step 65_536) {
                emit(coverChunk(content.copyOfRange(start, minOf(start + 65_536, content.size))))
            }
        }
    }
}

internal suspend fun <T> call(block: suspend () -> T): T = try {
    block()
} catch (e: GatewayException) {
    val code = when (e.status) {
        400 -> GrpcStatusCode.INVALID_ARGUMENT
        401 -> GrpcStatusCode.UNAUTHENTICATED
        403 -> GrpcStatusCode.PERMISSION_DENIED
        404 -> GrpcStatusCode.NOT_FOUND
        409 -> when (e.error?.code) {
            ApiErrorCode.ALREADY_IN_LIBRARY, ApiErrorCode.USER_NAME_TAKEN, ApiErrorCode.PLATFORM_CODE_USED -> GrpcStatusCode.ALREADY_EXISTS
            ApiErrorCode.OLD_SHELVES_CHANGED, ApiErrorCode.CUT_STATUSES_CHANGED, ApiErrorCode.DELIVERY_CHANGED -> GrpcStatusCode.ABORTED
            else -> GrpcStatusCode.FAILED_PRECONDITION
        }

        429 -> GrpcStatusCode.RESOURCE_EXHAUSTED
        else -> throw e
    }
    val values = e.error?.values
    val reason = e.error?.reason?.let { RefusalReason.valueOf(it.name) }
    throw code.asRefusal(e.message, Refusal(reason, values?.value, values?.min, values?.max, values?.itemKind))
}

private fun DomainWing.toProto(): Wing = Wing.entries.single { it.toString() == name }

private fun ApiAccount.toProto(): Account {
    val api = this
    return Account {
        id = api.id
        userName = api.userName
        displayName = api.displayName
        role = AccountRole.entries.single { it.toString() == api.role.name }
        api.passwordLinkUsedAt?.let { passwordLinkUsedAt = it.toTimestamp() }
        api.lastPasswordLinkUseAt?.let { lastPasswordLinkUseAt = it.toTimestamp() }
    }
}

private fun ApiManagedAccount.toProto(): ManagedAccount {
    val api = this
    return ManagedAccount {
        id = api.id
        userName = api.userName
        displayName = api.displayName
        role = AccountRole.entries.single { it.toString() == api.role.name }
        state = AccountState.entries.single { it.toString() == api.state.name }
        createdAt = api.createdAt.toTimestamp()
        api.passwordLinkExpiresAt?.let { passwordLinkExpiresAt = it.toTimestamp() }
        new = api.isNew
    }
}

private fun ApiLibraryChange.toProto(): LibraryChange {
    val api = this
    return LibraryChange {
        wing = api.wing.toProto()
        revision = api.revision
        items = api.items.map { it.toProto() }
        removedItemIds = api.removedItemIds
        shelves = api.shelves.map { it.toProto() }
        api.shelfOrder?.let { shelfOrder = ShelfOrder { shelfIds = it } }
        api.cart?.let { cart = Cart { itemIds = it; trays = api.cartTrays.orEmpty() } }
        api.customStatuses?.let { all -> customStatuses = CustomStatuses { statuses = all.map { it.toProto() } } }
        api.crate?.let { crate = it.toProto() }
        api.oldShelves?.let { oldShelves = it.toOldShelves() }
        api.cutStatuses?.let { cutStatuses = it.toCutStatuses() }
        deliveries = api.deliveries.map { it.toProto() }
        api.deliveryOrder?.let { deliveryOrder = DeliveryOrder { deliveryIds = it } }
    }
}

private fun ApiDelivery.toProto(): Delivery {
    val api = this
    return Delivery {
        id = api.id
        ready = api.ready
        createdAt = api.createdAt.toTimestamp()
        lines = api.lines.map { line ->
            DeliveryLine {
                id = line.id
                text = line.text
                state = DeliveryLineState.entries.single { it.toString() == line.state.name }
                line.kind?.let { found -> kind = ItemKind.entries.single { it.toString() == found.name } }
                line.recordId?.let { recordId = it }
                line.itemId?.let { itemId = it }
            }
        }
    }
}

private fun DeliveryLineChange.toApi(): SettledLine = when (val change = checkNotNull(kind)) {
    is DeliveryLineChange.Kind.CorrectedText -> SettledLine(lineId, correctedText = change.value)
    is DeliveryLineChange.Kind.Result -> SettledLine(
        lineId,
        result = when (val outcome = checkNotNull(change.value.outcome)) {
            is DeliveryLineResult.Outcome.Found -> LineResult(change.value.text, ApiDeliveryLineState.FOUND, outcome.value.recordId)
            is DeliveryLineResult.Outcome.NotFound -> LineResult(change.value.text, ApiDeliveryLineState.NOT_FOUND)
            is DeliveryLineResult.Outcome.NotAvailable -> LineResult(change.value.text, ApiDeliveryLineState.NOT_AVAILABLE)
        },
    )
}

private fun List<ApiOldShelf>.toOldShelves() = OldShelves {
    shelves = map { old ->
        OldShelf {
            id = old.id
            name = old.name
            itemIds = old.itemIds
            index = old.index
        }
    }
}

private fun List<ApiCutStatus>.toCutStatuses() = CutStatuses {
    statuses = map { cut ->
        CutStatus {
            id = cut.id
            name = cut.name
            color = cut.color
            itemIds = cut.itemIds
        }
    }
}

private fun List<CratedBook>.toProto() = Crate {
    items = map { crated ->
        CratedItem {
            item = crated.item.toProto()
            crated.from?.let { target ->
                from = Target {
                    place = target.place.toProto()
                    index = target.index
                }
            }
        }
    }
}

private fun ItemPlace.toProto(): Place {
    val api = this
    return Place {
        kind = when (api) {
            ItemPlace.Cart -> Place.Kind.Cart(OnCart {})
            is ItemPlace.OnShelf -> Place.Kind.ShelfId(api.shelfId)
            ItemPlace.Crate -> Place.Kind.Crate(InCrate {})
        }
    }
}

private fun ApiShelf.toProto(): Shelf {
    val api = this
    return Shelf {
        id = api.id
        name = api.name
        itemIds = api.itemIds
        handItemIds = api.handOrder
    }
}

private fun ApiCustomStatus.toProto(): CustomStatus {
    val api = this
    return CustomStatus {
        id = api.id
        name = api.name
        color = api.color
    }
}

private fun LibraryItem.toProto(): Item {
    val api = this
    return Item {
        id = api.id
        kind = ItemKind.entries.single { it.toString() == api.kind.name }
        recordId = api.recordId
        place = api.place.toProto()
        api.status?.let { ref ->
            status = ItemStatus {
                kind = when (ref) {
                    is StatusRef.BuiltIn ->
                        ItemStatus.Kind.BuiltIn(BuiltInStatus.entries.single { it.toString() == ref.status.name })

                    is StatusRef.Custom -> ItemStatus.Kind.CustomStatusId(ref.statusId)
                }
            }
        }
        api.format?.let { value -> format = BookFormat.entries.single { it.toString() == value.name } }
        experiences = api.reads.map { read ->
            Experience {
                id = read.id
                read.season?.let { season = it }
                content = ReadRequest(read.date, read.ratingQuarters, read.review, read.venue, read.extent, read.minutes).toUncheckedProto()
            }
        }
        crossedOut = api.crossedOut.map { line ->
            CrossedOutLine {
                id = line.id
                kind = when (line.kind) {
                    ApiCrossedOutKind.READ -> CrossedOutKind.EXPERIENCE
                    ApiCrossedOutKind.OPINION -> CrossedOutKind.OPINION
                    ApiCrossedOutKind.NOTES -> CrossedOutKind.NOTES
                }
                line.date?.let { date = it }
                line.ratingQuarters?.let { ratingQuarters = it }
                line.text?.let { text = it }
                experiencesAbove = line.readsAbove
                line.season?.let { season = it }
                val facts = ReadRequest(venue = line.venue, extent = line.extent).toUncheckedProto()
                if (facts.presence.hasVenue) venue = facts.venue
                if (facts.presence.hasExtent) extent = facts.extent
                line.minutes?.let { minutes = it }
            }
        }
        addedAt = api.addedAt.toTimestamp()
        api.privateNotes?.let { privateNotes = it }
        api.opinion?.let { opinion = it.toProto() }
        val copies = Copies(api.edition, api.holdings).toUncheckedProto()
        if (copies.presence.hasEdition) edition = copies.edition
        holdings = copies.holdings
        seasons = api.seasons.map { progress ->
            SeasonProgress {
                season = progress.season
                episodes = progress.episodes
                progress.opinion?.let { opinion = it.toProto() }
                progress.privateNotes?.let { privateNotes = it }
            }
        }
        api.ownTotalMinutes?.let { totalMinutes = it }
        api.stackId?.let { stackId = it }
        faceOut = api.faceOut
        api.coverCrops?.let { coverCrops = it.toProto() }
    }
}

private fun ApiOpinion.toProto(): Opinion {
    val api = this
    return Opinion {
        api.ratingQuarters?.let { ratingQuarters = it }
        api.review?.let { review = it }
    }
}

private fun Target.toApi() = ItemTarget(
    place = when (val kind = place.kind) {
        is Place.Kind.ShelfId -> ItemPlace.OnShelf(kind.value)
        is Place.Kind.Cart -> ItemPlace.Cart
        is Place.Kind.Crate -> ItemPlace.Crate
        null -> throw GrpcStatusCode.INVALID_ARGUMENT.asException("The target has no place.")
    },
    index = index,
    tray = if (presence.hasTray) ItemTray(tray.number, if (tray.presence.hasOpened) tray.opened else null, tray.crossingItemIds) else null,
)

private fun ItemStatus.toApi(): StatusRef = when (val kind = kind) {
    is ItemStatus.Kind.BuiltIn -> StatusRef.BuiltIn(DomainBuiltInStatus.valueOf(kind.value.toString()))
    is ItemStatus.Kind.CustomStatusId -> StatusRef.Custom(kind.value)
    null -> throw GrpcStatusCode.INVALID_ARGUMENT.asException("The status is missing.")
}

private fun ExperienceContent.toApi() =
    ReadRequest(
        date.takeIf { presence.hasDate },
        ratingQuarters.takeIf { presence.hasRatingQuarters },
        review.takeIf { presence.hasReview },
        if (presence.hasVenue) venue.toApi() else null,
        if (presence.hasExtent) extent.toApi() else null,
        minutes.takeIf { presence.hasMinutes },
    )

private fun BookEdition.toProto(): Edition {
    val api = this
    return Edition {
        id = api.id
        workId = "work-of-${api.id}"
        title = api.title
        api.subtitle?.let { subtitle = it }
        authors = api.authors
        api.publisher?.let { publisher = it }
        api.publishDate?.let { publishDate = it }
        api.pageCount?.let { pageCount = it }
        api.language?.let { language = it }
        api.heightMm?.let { heightMm = it }
        api.widthMm?.let { widthMm = it }
        api.thicknessMm?.let { thicknessMm = it }
        api.isbn10?.let { isbn10 = it }
        api.isbn13?.let { isbn13 = it }
        api.cover?.let { cover = it.toProto() }
        source = api.source.toProto()
        sourceKey = api.sourceKey
    }
}

internal fun RecordCover.toProto(): Cover {
    val api = this
    return Cover {
        key = api.key
        width = api.width
        height = api.height
        dominantColors = api.dominantColors
    }
}

private fun BookSource.toProto() = EditionSource.entries.single { it.toString() == name }

private fun BookCandidate.toProto(): EditionCandidate {
    val api = this
    return EditionCandidate {
        source = api.source.toProto()
        sourceKey = api.sourceKey
        title = api.title
        authors = api.authors
        api.publishYear?.let { publishYear = it }
        api.isbn13?.let { isbn13 = it }
        api.publisher?.let { publisher = it }
    }
}

private fun ManualEdition.toApi() = ManualBookRequest(
    title = title,
    subtitle = subtitle.takeIf { presence.hasSubtitle },
    authors = authors,
    publisher = publisher.takeIf { presence.hasPublisher },
    publishDate = publishDate.takeIf { presence.hasPublishDate },
    pageCount = pageCount.takeIf { presence.hasPageCount },
    language = language.takeIf { presence.hasLanguage },
    heightMm = heightMm.takeIf { presence.hasHeightMm },
    widthMm = widthMm.takeIf { presence.hasWidthMm },
    thicknessMm = thicknessMm.takeIf { presence.hasThicknessMm },
    coverKey = coverKey.takeIf { presence.hasCoverKey },
    isbn13 = isbn13.takeIf { presence.hasIsbn13 },
)
