package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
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
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext

internal val noConnection = GatewayException("No connection.")
internal val unreadable = GatewayException("The answer isn't readable.", status = 200)

internal fun apiError(status: Int, code: ApiErrorCode) = GatewayException(code.name, status, ApiError(code, code.name))

/** The answer to the picture after the last one that the account can add in 24 hours. */
internal val coversOfTheDay = GatewayException(
    "Refused", 429, ApiError(ApiErrorCode.TOO_MANY_REQUESTS, "Refused", ApiErrorReason.COVERS_OF_THE_DAY, ApiErrorValues(max = 500)),
)

/** Records the calls to [api] by the name of the function. A test can stop and break them. */
internal class FaultyGateway(private val api: GatewayApi) : GatewayApi by api {
    val calls = mutableListOf<String>()
    private val rejected = mutableMapOf<String, GatewayException>()
    private val lost = mutableMapOf<String, GatewayException>()
    private val gates = mutableMapOf<String, CompletableDeferred<Unit>>()

    /** The number of calls that run now, and the largest number. */
    private var running = 0
    var mostRunning = 0

    /** True: a call that waits for a gate ignores its cancellation. */
    var ignoresCancellation = false

    /** The next call of [name] does nothing and fails. */
    fun reject(name: String, error: GatewayException) {
        rejected[name] = error
    }

    /** The next call of [name] has its effect, but its response is lost. */
    fun lose(name: String, error: GatewayException = noConnection) {
        lost[name] = error
    }

    /** The calls of [name] wait until the test completes the result. */
    fun stop(name: String): CompletableDeferred<Unit> = CompletableDeferred<Unit>().also { gates[name] = it }

    fun count(name: String): Int = calls.count { it == name }

    private suspend fun <T> call(name: String, send: suspend () -> T): T {
        calls += name
        running++
        mostRunning = maxOf(mostRunning, running)
        try {
            val gate = gates[name]
            if (ignoresCancellation) withContext(NonCancellable) { gate?.await() } else gate?.await()
            rejected.remove(name)?.let { throw it }
            val result = if (ignoresCancellation) withContext(NonCancellable) { send() } else send()
            lost.remove(name)?.let { throw it }
            return result
        } finally {
            running--
        }
    }

    override val auth = object : AuthApi {
        private val api = this@FaultyGateway.api.auth
        override suspend fun instance() = call("instance") { api.instance() }
        override suspend fun register(request: RegisterRequest) = call("register") { api.register(request) }
        override suspend fun login(request: LoginRequest) = call("login") { api.login(request) }
        override suspend fun logout() = call("logout") { api.logout() }
        override suspend fun me() = call("me") { api.me() }
        override suspend fun updateProfile(displayName: String) = call("updateProfile") { api.updateProfile(displayName) }
        override suspend fun changePassword(request: ChangePasswordRequest) = call("changePassword") { api.changePassword(request) }
        override suspend fun createInvite() = call("createInvite") { api.createInvite() }
        override suspend fun usePasswordLink(request: UsePasswordLinkRequest) = call("usePasswordLink") { api.usePasswordLink(request) }
        override suspend fun removePasswordLetter() = call("removePasswordLetter") { api.removePasswordLetter() }
        override suspend fun openedLetters() = call("openedLetters") { api.openedLetters() }
        override suspend fun changeOpenedLetters(request: ChangeOpenedLettersRequest) =
            call("changeOpenedLetters") { api.changeOpenedLetters(request) }
    }

    override val books = object : BooksApi {
        private val api = this@FaultyGateway.api.books
        override suspend fun lookup(isbn: String) = call("lookup") { api.lookup(isbn) }
        override suspend fun search(query: String, limit: Int) = call("search") { api.search(query, limit) }
        override suspend fun importBook(request: ImportBookRequest) = call("importBook") { api.importBook(request) }
        override suspend fun createManual(request: ManualBookRequest) = call("createManual") { api.createManual(request) }
        override suspend fun updateManual(editionId: String, request: ManualBookRequest) =
            call("updateManual") { api.updateManual(editionId, request) }

        override suspend fun uploadCover(content: ByteArray, contentType: String) =
            call("uploadCover") { api.uploadCover(content, contentType) }

        override suspend fun startBatch(isbns: List<String>, key: String?) = call("startBatch") { api.startBatch(isbns, key) }
        override suspend fun getBatch(batchId: String, cursor: String?) = call("getBatch") { api.getBatch(batchId, cursor) }
        override suspend fun listBatches() = call("listBatches") { api.listBatches() }
        override suspend fun cancelBatch(batchId: String) = call("cancelBatch") { api.cancelBatch(batchId) }
    }

    override val records = object : RecordsApi {
        private val api = this@FaultyGateway.api.records
        override suspend fun search(kind: ItemKind, query: String, year: Int?, limit: Int) = call("searchRecords") { api.search(kind, query, year, limit) }
        override suspend fun get(recordId: String) = call("getRecord") { api.get(recordId) }
        override suspend fun createManual(request: ManualRecordRequest) = call("createRecord") { api.createManual(request) }
        override suspend fun updateManual(recordId: String, request: ManualRecordRequest) = call("updateRecord") { api.updateManual(recordId, request) }
        override suspend fun ownPlatforms() = call("ownPlatforms") { api.ownPlatforms() }
    }

    override val wings = object : WingsApi {
        private val api = this@FaultyGateway.api.wings
        override suspend fun getWings() = call("getWings") { api.getWings() }
        override suspend fun openWing(wing: Wing) = call("openWing") { api.openWing(wing) }
        override suspend fun reorderWings(wings: List<Wing>) = call("reorderWings") { api.reorderWings(wings) }
    }

    override fun library(wing: Wing): LibraryApi = Library(api.library(wing))

    private inner class Library(private val api: LibraryApi) : LibraryApi {
        override suspend fun getLibrary() = call("getLibrary") { api.getLibrary() }
        override suspend fun loadLibrary(known: String?) = call("getLibrary") { api.loadLibrary(known) }
        override suspend fun addItem(recordId: String, target: ItemTarget, edition: GameCopy?) =
            call("addItem") { api.addItem(recordId, target, edition) }

        override suspend fun moveItem(itemId: String, target: ItemTarget) = call("moveItem") { api.moveItem(itemId, target) }
        override suspend fun putInCrate(itemId: String, expectedCrateIds: List<String>) =
            call("putInCrate") { api.putInCrate(itemId, expectedCrateIds) }

        override suspend fun emptyCrate(itemIds: List<String>) = call("emptyCrate") { api.emptyCrate(itemIds) }
        override suspend fun removeItem(itemId: String) = call("removeItem") { api.removeItem(itemId) }
        override suspend fun setStatus(itemId: String, status: StatusRef) = call("setStatus") { api.setStatus(itemId, status) }
        override suspend fun setFormat(itemId: String, format: BookFormat?) = call("setFormat") { api.setFormat(itemId, format) }
        override suspend fun setOpinion(itemId: String, request: OpinionRequest, season: Int?) =
            call("setOpinion") { api.setOpinion(itemId, request, season) }

        override suspend fun setPrivateNotes(itemId: String, request: PrivateNotesRequest, season: Int?) =
            call("setPrivateNotes") { api.setPrivateNotes(itemId, request, season) }

        override suspend fun addRead(itemId: String, request: ReadRequest, season: Int?) =
            call("addRead") { api.addRead(itemId, request, season) }
        override suspend fun finishOpinion(itemId: String, request: FinishOpinionRequest, season: Int?) =
            call("finishOpinion") { api.finishOpinion(itemId, request, season) }

        override suspend fun setEpisodesSeen(itemId: String, season: Int, request: SetEpisodesRequest) =
            call("setEpisodesSeen") { api.setEpisodesSeen(itemId, season, request) }

        override suspend fun setTotalMinutes(itemId: String, request: SetTotalMinutesRequest) =
            call("setTotalMinutes") { api.setTotalMinutes(itemId, request) }

        override suspend fun setCopies(itemId: String, request: SetCopiesRequest) = call("setCopies") { api.setCopies(itemId, request) }
        override suspend fun setCoverCrops(itemId: String, request: SetCoverCropsRequest) =
            call("setCoverCrops") { api.setCoverCrops(itemId, request) }

        override suspend fun updateRead(readId: String, request: UpdateReadRequest) = call("updateRead") { api.updateRead(readId, request) }
        override suspend fun crossOutRead(readId: String) = call("crossOutRead") { api.crossOutRead(readId) }
        override suspend fun restoreLine(lineId: String) = call("restoreLine") { api.restoreLine(lineId) }
        override suspend fun rubOutLine(lineId: String) = call("rubOutLine") { api.rubOutLine(lineId) }
        override suspend fun createShelf(name: String, index: Int) = call("createShelf") { api.createShelf(name, index) }
        override suspend fun renameShelf(shelfId: String, name: String) = call("renameShelf") { api.renameShelf(shelfId, name) }
        override suspend fun moveShelf(shelfId: String, index: Int) = call("moveShelf") { api.moveShelf(shelfId, index) }
        override suspend fun reorderShelf(shelfId: String, itemIds: List<String>) =
            call("reorderShelf") { api.reorderShelf(shelfId, itemIds) }

        override suspend fun restoreShelfOrder(shelfId: String) = call("restoreShelfOrder") { api.restoreShelfOrder(shelfId) }
        override suspend fun deleteShelf(shelfId: String, moveItemsToShelfId: String?, expectedOldShelfIds: List<String>) =
            call("deleteShelf") { api.deleteShelf(shelfId, moveItemsToShelfId, expectedOldShelfIds) }

        override suspend fun restoreShelf(oldShelfId: String, index: Int?, expectedOldShelfIds: List<String>) =
            call("restoreShelf") { api.restoreShelf(oldShelfId, index, expectedOldShelfIds) }

        override suspend fun deleteOldShelf(oldShelfId: String, expectedOldShelfIds: List<String>) =
            call("deleteOldShelf") { api.deleteOldShelf(oldShelfId, expectedOldShelfIds) }

        override suspend fun createCustomStatus(request: CustomStatusRequest) =
            call("createCustomStatus") { api.createCustomStatus(request) }

        override suspend fun updateCustomStatus(statusId: String, request: CustomStatusRequest) =
            call("updateCustomStatus") { api.updateCustomStatus(statusId, request) }

        override suspend fun deleteCustomStatus(statusId: String, replacement: BuiltInStatus, expectedCutStatusIds: List<String>) =
            call("deleteCustomStatus") { api.deleteCustomStatus(statusId, replacement, expectedCutStatusIds) }

        override suspend fun restoreCustomStatus(cutStatusId: String, expectedCutStatusIds: List<String>) =
            call("restoreCustomStatus") { api.restoreCustomStatus(cutStatusId, expectedCutStatusIds) }

        override suspend fun deleteCutStatus(cutStatusId: String, expectedCutStatusIds: List<String>) =
            call("deleteCutStatus") { api.deleteCutStatus(cutStatusId, expectedCutStatusIds) }

        override suspend fun createDelivery(key: String, lines: List<String>) = call("createDelivery") { api.createDelivery(key, lines) }
        override suspend fun settleDelivery(deliveryId: String, lines: List<SettledLine>) = call("settleDelivery") { api.settleDelivery(deliveryId, lines) }
        override suspend fun stopDelivery(deliveryId: String) = call("stopDelivery") { api.stopDelivery(deliveryId) }
        override suspend fun postponeDelivery(deliveryId: String) = call("postponeDelivery") { api.postponeDelivery(deliveryId) }
        override suspend fun takeFromDelivery(deliveryId: String, request: TakeFromDeliveryRequest) = call("takeFromDelivery") { api.takeFromDelivery(deliveryId, request) }
        override suspend fun bringBackDelivery(deliveryId: String) = call("bringBackDelivery") { api.bringBackDelivery(deliveryId) }
        override suspend fun finishDelivery(deliveryId: String) = call("finishDelivery") { api.finishDelivery(deliveryId) }
        override suspend fun dropDeliveryLines(deliveryId: String, lineIds: List<String>) = call("dropDeliveryLines") { api.dropDeliveryLines(deliveryId, lineIds) }
    }

    override val friends = object : FriendsApi {
        private val api = this@FaultyGateway.api.friends
        override suspend fun getFriends() = call("getFriends") { api.getFriends() }
        override suspend fun sendRequest(address: String, invite: InviteTicket?) = call("sendRequest") { api.sendRequest(address, invite) }
        override suspend fun cancelRequest(requestId: String) = call("cancelRequest") { api.cancelRequest(requestId) }
        override suspend fun acceptLetter(letterId: String, confirmedKeyId: String?) =
            call("acceptLetter") { api.acceptLetter(letterId, confirmedKeyId) }

        override suspend fun declineLetter(letterId: String) = call("declineLetter") { api.declineLetter(letterId) }
        override suspend fun removeFriend(friendId: String) = call("removeFriend") { api.removeFriend(friendId) }
        override suspend fun confirmNewLock(id: String, confirmedKeyId: String) =
            call("confirmNewLock") { api.confirmNewLock(id, confirmedKeyId) }

        override suspend fun createInvite() = call("createFriendInvite") { api.createInvite() }
        override suspend fun revokeInvite(inviteId: String) = call("revokeInvite") { api.revokeInvite(inviteId) }
        override suspend fun addBlock(target: BlockTarget) = call("addBlock") { api.addBlock(target) }
        override suspend fun removeBlock(blockId: String) = call("removeBlock") { api.removeBlock(blockId) }
    }

    override val visits = object : VisitApi {
        private val api = this@FaultyGateway.api.visits
        override suspend fun firstPage(friendId: String, wing: Wing, knownVersion: String?) = call("firstPage") { api.firstPage(friendId, wing, knownVersion) }
        override suspend fun nextPage(friendId: String, wing: Wing, page: String) = call("nextPage") { api.nextPage(friendId, wing, page) }
        override suspend fun copyCover(friendId: String, itemId: String) = call("copyCover") { api.copyCover(friendId, itemId) }
    }

    override val sharing = object : SharingApi {
        private val api = this@FaultyGateway.api.sharing
        override suspend fun getSharing() = call("getSharing") { api.getSharing() }
        override suspend fun setSwitches(switches: SharingSwitches) = call("setSwitches") { api.setSwitches(switches) }
        override suspend fun setWingShared(wing: Wing, isShared: Boolean) = call("setWingShared") { api.setWingShared(wing, isShared) }
        override suspend fun removeFriendsLetter() = call("removeFriendsLetter") { api.removeFriendsLetter() }
        override suspend fun setHidden(itemId: String, hidden: Boolean) = call("setHidden") { api.setHidden(itemId, hidden) }
    }

    override val export = object : ExportApi {
        private val api = this@FaultyGateway.api.export
        override suspend fun export(request: ExportRequest, receive: (ByteArray) -> Unit) = call("export") { api.export(request, receive) }
    }

    override val federation = object : FederationAdminApi {
        private val api = this@FaultyGateway.api.federation
        override suspend fun getSettings() = call("getSettings") { api.getSettings() }
        override suspend fun setMode(mode: FederationMode) = call("setMode") { api.setMode(mode) }
        override suspend fun addRule(list: RuleList, pattern: String) = call("addRule") { api.addRule(list, pattern) }
        override suspend fun removeRule(ruleId: String) = call("removeRule") { api.removeRule(ruleId) }
        override suspend fun getAccounts() = call("getContacts") { api.getAccounts() }
        override suspend fun setAccountEnabled(accountId: String, enabled: Boolean) =
            call("setAccountEnabled") { api.setAccountEnabled(accountId, enabled) }

        override suspend fun rotateKey(keyId: String) = call("rotateKey") { api.rotateKey(keyId) }
        override suspend fun finishKeyRotation(keyId: String) = call("finishKeyRotation") { api.finishKeyRotation(keyId) }
        override suspend fun confirmKeyBackup(keyId: String) = call("confirmKeyBackup") { api.confirmKeyBackup(keyId) }
        override suspend fun runSelfTest() = call("runSelfTest") { api.runSelfTest() }
    }

    override val accounts = object : AccountAdminApi {
        private val api = this@FaultyGateway.api.accounts
        override suspend fun getAccounts() = call("getAccounts") { api.getAccounts() }
        override suspend fun markSeen(listedAt: Instant) = call("markSeen") { api.markSeen(listedAt) }
        override suspend fun setState(accountId: String, state: AccountState) = call("setState") { api.setState(accountId, state) }
        override suspend fun delete(accountId: String) = call("delete") { api.delete(accountId) }
        override suspend fun createPasswordLink(accountId: String) = call("createPasswordLink") { api.createPasswordLink(accountId) }
        override suspend fun cancelPasswordLink(accountId: String) = call("cancelPasswordLink") { api.cancelPasswordLink(accountId) }
        override suspend fun getInvites() = call("getOpenInvites") { api.getInvites() }
        override suspend fun cancelInvite(inviteId: String) = call("cancelInvite") { api.cancelInvite(inviteId) }
        override suspend fun setRegistrationMode(mode: RegistrationMode) = call("setRegistrationMode") { api.setRegistrationMode(mode) }
    }
}
