package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.common.callBackend
import io.github.mr3zee.artlibrary.common.findInBackend
import io.github.mr3zee.artlibrary.common.shownName
import io.github.mr3zee.artlibrary.federation.friends.AccountDirectory
import io.github.mr3zee.artlibrary.federation.friends.LocalAccount
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.AccountState
import io.github.mr3zee.artlibrary.library.v1.FindAccountRequest
import io.github.mr3zee.artlibrary.library.v1.ListInactiveAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.uuid.Uuid

/** @param onFound runs for each account that exists */
internal class LibraryAccounts(
    private val accounts: AccountService,
    private val administration: AccountAdministrationService,
    private val onFound: () -> Unit,
) : AccountDirectory {
    override suspend fun byId(id: Uuid) = find(FindAccountRequest { key = FindAccountRequest.Key.AccountId(id.toString()) })

    override suspend fun byUserName(userName: String) =
        find(FindAccountRequest { key = FindAccountRequest.Key.UserName(userName) })

    private suspend fun find(request: FindAccountRequest): LocalAccount? {
        val account = findInBackend { accounts.findAccount(request) }?.account ?: return null
        onFound()
        return LocalAccount(
            Uuid.parse(account.id), account.userName, shownName(account.displayName, account.userName),
            isActive = account.state != AccountState.OFF,
        )
    }

    override suspend fun inactiveIds(): Set<Uuid> =
        callBackend { administration.listInactiveAccounts(ListInactiveAccountsRequest {}) }.accountIds.mapTo(mutableSetOf(), Uuid::parse)
}
