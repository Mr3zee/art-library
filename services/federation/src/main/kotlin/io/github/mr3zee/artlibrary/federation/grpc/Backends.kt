package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.common.shownName
import io.github.mr3zee.artlibrary.federation.friends.AccountDirectory
import io.github.mr3zee.artlibrary.federation.friends.LocalAccount
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.AccountState
import io.github.mr3zee.artlibrary.library.v1.FindAccountRequest
import io.github.mr3zee.artlibrary.library.v1.ListInactiveAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlin.uuid.Uuid
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.asException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode

private val CALL_TIME_LIMIT = 8.seconds

/**
 * Calls `library` or `catalog`. A status that isn't in [expected] never reaches the caller of this service: a service that
 * isn't available gives UNAVAILABLE, and everything else is a bug.
 */
internal suspend fun <T> callBackend(
    vararg expected: GrpcStatusCode,
    timeLimit: Duration = CALL_TIME_LIMIT,
    call: suspend () -> T,
): T = try {
    withTimeout(timeLimit) { call() }
} catch (e: GrpcStatusException) {
    if (e.status.statusCode in expected) throw e
    throw backendFailure(e)
}

internal fun backendFailure(e: GrpcStatusException): Exception = when (e.status.statusCode) {
    // The backend sets CANCELLED when it stops.
    GrpcStatusCode.UNAVAILABLE, GrpcStatusCode.CANCELLED, GrpcStatusCode.DEADLINE_EXCEEDED ->
        GrpcStatusCode.UNAVAILABLE.asException("A service isn't available.")

    else -> IllegalStateException("A backend answered with ${e.status.statusCode}", e)
}

/** Returns `null` for the answer NOT_FOUND. */
internal suspend fun <T : Any> findInBackend(timeLimit: Duration = CALL_TIME_LIMIT, call: suspend () -> T): T? = try {
    callBackend(GrpcStatusCode.NOT_FOUND, timeLimit = timeLimit, call = call)
} catch (e: GrpcStatusException) {
    if (e.status.statusCode == GrpcStatusCode.NOT_FOUND) null else throw e
}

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
