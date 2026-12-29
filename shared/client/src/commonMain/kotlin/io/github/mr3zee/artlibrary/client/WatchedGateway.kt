package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.auth.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.auth.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.FinishOpinionRequest
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.SetCopiesRequest
import io.github.mr3zee.artlibrary.api.library.SetCoverCropsRequest
import io.github.mr3zee.artlibrary.api.library.SetEpisodesRequest
import io.github.mr3zee.artlibrary.api.library.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.api.library.SettledLine
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryRequest
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.client.admin.AccountAdminApi
import io.github.mr3zee.artlibrary.client.auth.AuthApi
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.export.ExportApi
import io.github.mr3zee.artlibrary.client.federation.FederationAdminApi
import io.github.mr3zee.artlibrary.client.friends.FriendsApi
import io.github.mr3zee.artlibrary.client.friends.SharingApi
import io.github.mr3zee.artlibrary.client.friends.VisitApi
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.library.WingsApi
import io.github.mr3zee.artlibrary.client.records.RecordsApi
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.time.Instant

/** True: the gateway doesn't know the session of the call. A wrong password at sign-in isn't such an error. */
internal val GatewayException.isSessionEnd: Boolean
    get() = status == 401 && error?.code != ApiErrorCode.INVALID_CREDENTIALS

/**
 * Tells the app when a call finds that the session ended. The call still fails with its exception.
 * Before an answer reaches the app, [prepare] gets it.
 *
 * Another tab of the browser can change the account of the cookie. The IDs in most calls belong to one account, so the
 * gateway rejects them for another one. The other calls first [verify] the account.
 *
 * @param session a value that changes with each session. An answer to a call from an older session has no effect.
 * @param prepare must not fail
 */
internal class WatchedGateway(
    private val api: GatewayApi,
    private val session: () -> Int,
    private val onSessionEnd: () -> Unit,
    private val verify: suspend () -> Unit,
    private val prepare: suspend (Any?) -> Unit = {},
) : GatewayApi {
    override val auth: AuthApi = WatchedAuth(api.auth)
    override val wings: WingsApi = WatchedWings(api.wings)
    override val books: BooksApi = WatchedBooks(api.books)
    override val records: RecordsApi = WatchedRecords(api.records)
    override val friends: FriendsApi = WatchedFriends(api.friends)
    override val visits: VisitApi = WatchedVisits(api.visits)
    override val sharing: SharingApi = WatchedSharing(api.sharing)
    override val export: ExportApi = WatchedExport(api.export)
    override val federation: FederationAdminApi = WatchedFederation(api.federation)
    override val accounts: AccountAdminApi = WatchedAccounts(api.accounts)

    override fun library(wing: Wing): LibraryApi = WatchedLibrary(api.library(wing))

    private suspend inline fun <T> watch(call: () -> T): T {
        val before = session()
        try {
            return call().also { prepare(it) }
        } catch (e: GatewayException) {
            if (e.isSessionEnd && session() == before) onSessionEnd()
            throw e
        }
    }

    private suspend inline fun <T> watchVerified(call: () -> T): T = watch {
        try {
            verify()
        } catch (e: GatewayException) {
            throw if (e.isResultUnknown) GatewayException("The check of the account failed: ${e.message}", e.status, e.error, e, isSent = false, reason = ClientMessages.problemNotSent()) else e
        }
        call()
    }

    private inner class WatchedAuth(private val api: AuthApi) : AuthApi {
        override suspend fun instance() = watch { api.instance() }
        override suspend fun register(request: RegisterRequest) = watch { api.register(request) }
        override suspend fun login(request: LoginRequest) = watch { api.login(request) }
        override suspend fun logout() = watch { api.logout() }
        override suspend fun me() = watch { api.me() }
        override suspend fun updateProfile(displayName: String) = watchVerified { api.updateProfile(displayName) }
        override suspend fun changePassword(request: ChangePasswordRequest) = watchVerified { api.changePassword(request) }
        override suspend fun createInvite() = watchVerified { api.createInvite() }
        override suspend fun removePasswordLetter() = watchVerified { api.removePasswordLetter() }
        override suspend fun openedLetters() = watchVerified { api.openedLetters() }
        override suspend fun changeOpenedLetters(request: ChangeOpenedLettersRequest) = watchVerified { api.changeOpenedLetters(request) }
        override suspend fun usePasswordLink(request: UsePasswordLinkRequest) = watch { api.usePasswordLink(request) }
    }

    private inner class WatchedBooks(private val api: BooksApi) : BooksApi {
        override suspend fun lookup(isbn: String) = watch { api.lookup(isbn) }
        override suspend fun search(query: String, limit: Int) = watch { api.search(query, limit) }
        override suspend fun importBook(request: ImportBookRequest) = watch { api.importBook(request) }
        override suspend fun createManual(request: ManualBookRequest) = watchVerified { api.createManual(request) }
        override suspend fun updateManual(editionId: String, request: ManualBookRequest) =
            watch { api.updateManual(editionId, request) }

        override suspend fun uploadCover(content: ByteArray, contentType: String) =
            watch { api.uploadCover(content, contentType) }

        override suspend fun startBatch(isbns: List<String>, key: String?) = watchVerified { api.startBatch(isbns, key) }
        override suspend fun getBatch(batchId: String, cursor: String?) = watch { api.getBatch(batchId, cursor) }
        override suspend fun listBatches() = watch { api.listBatches() }
        override suspend fun cancelBatch(batchId: String) = watch { api.cancelBatch(batchId) }
    }

    private inner class WatchedRecords(private val api: RecordsApi) : RecordsApi {
        // The results have the records by hand of the account.
        override suspend fun search(kind: ItemKind, query: String, year: Int?, limit: Int) = watchVerified { api.search(kind, query, year, limit) }
        override suspend fun get(recordId: String) = watch { api.get(recordId) }
        override suspend fun createManual(request: ManualRecordRequest) = watchVerified { api.createManual(request) }
        override suspend fun updateManual(recordId: String, request: ManualRecordRequest) = watch { api.updateManual(recordId, request) }
        override suspend fun ownPlatforms() = watchVerified { api.ownPlatforms() }
    }

    private inner class WatchedWings(private val api: WingsApi) : WingsApi {
        override suspend fun getWings() = watch {
            verify()
            api.getWings()
        }

        override suspend fun openWing(wing: Wing) = watchVerified { api.openWing(wing) }
        override suspend fun reorderWings(wings: List<Wing>) = watchVerified { api.reorderWings(wings) }
    }

    private inner class WatchedLibrary(private val api: LibraryApi) : LibraryApi {
        override suspend fun loadLibrary(known: String?) = watch {
            verify()
            api.loadLibrary(known)
        }

        override suspend fun addItem(recordId: String, target: ItemTarget, edition: GameCopy?) = watchVerified { api.addItem(recordId, target, edition) }
        override suspend fun moveItem(itemId: String, target: ItemTarget) = watch { api.moveItem(itemId, target) }
        override suspend fun putInCrate(itemId: String, expectedCrateIds: List<String>) = watch { api.putInCrate(itemId, expectedCrateIds) }
        override suspend fun emptyCrate(itemIds: List<String>) = watch { api.emptyCrate(itemIds) }
        override suspend fun removeItem(itemId: String) = watch { api.removeItem(itemId) }
        override suspend fun setStatus(itemId: String, status: StatusRef) = watch { api.setStatus(itemId, status) }
        override suspend fun setFormat(itemId: String, format: BookFormat?) = watch { api.setFormat(itemId, format) }
        override suspend fun setOpinion(itemId: String, request: OpinionRequest, season: Int?) = watch { api.setOpinion(itemId, request, season) }
        override suspend fun setPrivateNotes(itemId: String, request: PrivateNotesRequest, season: Int?) =
            watch { api.setPrivateNotes(itemId, request, season) }

        override suspend fun setEpisodesSeen(itemId: String, season: Int, request: SetEpisodesRequest) =
            watch { api.setEpisodesSeen(itemId, season, request) }

        override suspend fun setTotalMinutes(itemId: String, request: SetTotalMinutesRequest) = watch { api.setTotalMinutes(itemId, request) }
        override suspend fun setCopies(itemId: String, request: SetCopiesRequest) = watch { api.setCopies(itemId, request) }
        override suspend fun setCoverCrops(itemId: String, request: SetCoverCropsRequest) = watch { api.setCoverCrops(itemId, request) }
        override suspend fun addRead(itemId: String, request: ReadRequest, season: Int?) = watch { api.addRead(itemId, request, season) }
        override suspend fun finishOpinion(itemId: String, request: FinishOpinionRequest, season: Int?) =
            watch { api.finishOpinion(itemId, request, season) }
        override suspend fun updateRead(readId: String, request: UpdateReadRequest) = watch { api.updateRead(readId, request) }
        override suspend fun crossOutRead(readId: String) = watch { api.crossOutRead(readId) }
        override suspend fun restoreLine(lineId: String) = watch { api.restoreLine(lineId) }
        override suspend fun rubOutLine(lineId: String) = watch { api.rubOutLine(lineId) }
        override suspend fun createShelf(name: String, index: Int) = watchVerified { api.createShelf(name, index) }
        override suspend fun renameShelf(shelfId: String, name: String) = watch { api.renameShelf(shelfId, name) }
        override suspend fun moveShelf(shelfId: String, index: Int) = watch { api.moveShelf(shelfId, index) }
        override suspend fun reorderShelf(shelfId: String, itemIds: List<String>) =
            watch { api.reorderShelf(shelfId, itemIds) }

        override suspend fun restoreShelfOrder(shelfId: String) = watch { api.restoreShelfOrder(shelfId) }
        override suspend fun deleteShelf(shelfId: String, moveItemsToShelfId: String?, expectedOldShelfIds: List<String>) =
            watch { api.deleteShelf(shelfId, moveItemsToShelfId, expectedOldShelfIds) }

        override suspend fun restoreShelf(oldShelfId: String, index: Int?, expectedOldShelfIds: List<String>) =
            watch { api.restoreShelf(oldShelfId, index, expectedOldShelfIds) }

        override suspend fun deleteOldShelf(oldShelfId: String, expectedOldShelfIds: List<String>) =
            watch { api.deleteOldShelf(oldShelfId, expectedOldShelfIds) }

        override suspend fun createCustomStatus(request: CustomStatusRequest) = watchVerified { api.createCustomStatus(request) }
        override suspend fun updateCustomStatus(statusId: String, request: CustomStatusRequest) =
            watch { api.updateCustomStatus(statusId, request) }

        override suspend fun deleteCustomStatus(statusId: String, replacement: BuiltInStatus, expectedCutStatusIds: List<String>) =
            watch { api.deleteCustomStatus(statusId, replacement, expectedCutStatusIds) }

        override suspend fun restoreCustomStatus(cutStatusId: String, expectedCutStatusIds: List<String>) =
            watch { api.restoreCustomStatus(cutStatusId, expectedCutStatusIds) }

        override suspend fun deleteCutStatus(cutStatusId: String, expectedCutStatusIds: List<String>) =
            watch { api.deleteCutStatus(cutStatusId, expectedCutStatusIds) }

        override suspend fun createDelivery(key: String, lines: List<String>) = watchVerified { api.createDelivery(key, lines) }
        override suspend fun settleDelivery(deliveryId: String, lines: List<SettledLine>) = watch { api.settleDelivery(deliveryId, lines) }
        override suspend fun stopDelivery(deliveryId: String) = watch { api.stopDelivery(deliveryId) }
        override suspend fun postponeDelivery(deliveryId: String) = watch { api.postponeDelivery(deliveryId) }
        override suspend fun takeFromDelivery(deliveryId: String, request: TakeFromDeliveryRequest) = watch { api.takeFromDelivery(deliveryId, request) }
        override suspend fun bringBackDelivery(deliveryId: String) = watch { api.bringBackDelivery(deliveryId) }
        override suspend fun finishDelivery(deliveryId: String) = watch { api.finishDelivery(deliveryId) }
        override suspend fun dropDeliveryLines(deliveryId: String, lineIds: List<String>) = watch { api.dropDeliveryLines(deliveryId, lineIds) }
    }

    private inner class WatchedFriends(private val api: FriendsApi) : FriendsApi {
        override suspend fun getFriends() = watch {
            verify()
            api.getFriends()
        }
        override suspend fun sendRequest(address: String, invite: InviteTicket?) = watchVerified { api.sendRequest(address, invite) }
        override suspend fun cancelRequest(requestId: String) = watch { api.cancelRequest(requestId) }
        override suspend fun acceptLetter(letterId: String, confirmedKeyId: String?) =
            watch { api.acceptLetter(letterId, confirmedKeyId) }

        override suspend fun declineLetter(letterId: String) = watch { api.declineLetter(letterId) }
        override suspend fun removeFriend(friendId: String) = watch { api.removeFriend(friendId) }
        override suspend fun confirmNewLock(id: String, confirmedKeyId: String) = watch { api.confirmNewLock(id, confirmedKeyId) }
        override suspend fun createInvite() = watchVerified { api.createInvite() }
        override suspend fun revokeInvite(inviteId: String) = watch { api.revokeInvite(inviteId) }
        override suspend fun addBlock(target: BlockTarget) = watchVerified { api.addBlock(target) }
        override suspend fun removeBlock(blockId: String) = watch { api.removeBlock(blockId) }
    }

    private inner class WatchedVisits(private val api: VisitApi) : VisitApi {
        override suspend fun firstPage(friendId: String, wing: Wing, knownVersion: String?) = watch { api.firstPage(friendId, wing, knownVersion) }
        override suspend fun nextPage(friendId: String, wing: Wing, page: String) = watch { api.nextPage(friendId, wing, page) }
        override suspend fun copyCover(friendId: String, itemId: String) = watch { api.copyCover(friendId, itemId) }
    }

    private inner class WatchedSharing(private val api: SharingApi) : SharingApi {
        override suspend fun getSharing() = watch {
            verify()
            api.getSharing()
        }
        override suspend fun setSwitches(switches: SharingSwitches) = watchVerified { api.setSwitches(switches) }
        override suspend fun setWingShared(wing: Wing, isShared: Boolean) = watchVerified { api.setWingShared(wing, isShared) }
        override suspend fun removeFriendsLetter() = watch { api.removeFriendsLetter() }
        override suspend fun setHidden(itemId: String, hidden: Boolean) = watch { api.setHidden(itemId, hidden) }
    }

    /** No ID in the call names the account, so without the check the user could get the data of the other account. */
    private inner class WatchedExport(private val api: ExportApi) : ExportApi {
        override suspend fun export(request: ExportRequest, receive: (ByteArray) -> Unit) = watchVerified { api.export(request, receive) }
    }

    /** The settings belong to the instance, and the gateway checks the role of the account. */
    private inner class WatchedFederation(private val api: FederationAdminApi) : FederationAdminApi {
        override suspend fun getSettings() = watch { api.getSettings() }
        override suspend fun setMode(mode: FederationMode) = watch { api.setMode(mode) }
        override suspend fun addRule(list: RuleList, pattern: String) = watch { api.addRule(list, pattern) }
        override suspend fun removeRule(ruleId: String) = watch { api.removeRule(ruleId) }
        override suspend fun getAccounts() = watch { api.getAccounts() }
        override suspend fun setAccountEnabled(accountId: String, enabled: Boolean) =
            watch { api.setAccountEnabled(accountId, enabled) }

        override suspend fun rotateKey(keyId: String) = watch { api.rotateKey(keyId) }
        override suspend fun finishKeyRotation(keyId: String) = watch { api.finishKeyRotation(keyId) }
        override suspend fun confirmKeyBackup(keyId: String) = watch { api.confirmKeyBackup(keyId) }
        override suspend fun runSelfTest() = watch { api.runSelfTest() }
    }

    /** The gateway checks the role, and an administrator can't change the own account here. So another account of the cookie changes nothing wrong. Only [markSeen] is about the own account. */
    private inner class WatchedAccounts(private val api: AccountAdminApi) : AccountAdminApi {
        override suspend fun getAccounts() = watch { api.getAccounts() }
        override suspend fun markSeen(listedAt: Instant) = watchVerified { api.markSeen(listedAt) }
        override suspend fun setState(accountId: String, state: AccountState) = watch { api.setState(accountId, state) }
        override suspend fun delete(accountId: String) = watch { api.delete(accountId) }
        override suspend fun createPasswordLink(accountId: String) = watch { api.createPasswordLink(accountId) }
        override suspend fun cancelPasswordLink(accountId: String) = watch { api.cancelPasswordLink(accountId) }
        override suspend fun getInvites() = watch { api.getInvites() }
        override suspend fun cancelInvite(inviteId: String) = watch { api.cancelInvite(inviteId) }
        override suspend fun setRegistrationMode(mode: RegistrationMode) = watch { api.setRegistrationMode(mode) }
    }
}
