package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.DeleteAccountDataRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListManualRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.common.callBackend
import io.github.mr3zee.artlibrary.federation.friends.Friends
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountDeletion
import io.github.mr3zee.artlibrary.library.v1.FindUsedRecordsRequest
import io.github.mr3zee.artlibrary.library.v1.FinishAccountDeletionRequest
import io.github.mr3zee.artlibrary.library.v1.ListAccountDeletionsRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.sync.v1.DeleteAccountDataRequest as DeleteImportsRequest
import io.github.mr3zee.artlibrary.sync.v1.ImportService
import io.github.mr3zee.artlibrary.sync.v1.invoke
import kotlin.time.Duration.Companion.minutes
import kotlin.uuid.Uuid
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import org.slf4j.LoggerFactory

/**
 * Completes the deletion of an account. `library` deleted the account and has a record of it until all other services deleted their data.
 *
 * This service does it, because it is the only one that calls all other ones. Each step works a second time without an effect. So after a
 * crash, the next run starts at the first step again.
 */
internal class AccountDeletions(
    private val library: AccountAdministrationService,
    private val catalog: CatalogService,
    private val imports: ImportService,
    private val friends: Friends,
) {
    /** One deletion that fails doesn't stop the next ones. */
    suspend fun run() {
        for (deletion in callBackend { library.listAccountDeletions(ListAccountDeletionsRequest {}) }.deletions) {
            try {
                complete(deletion)
            } catch (e: Exception) {
                // The timeout of a call is also a CancellationException.
                currentCoroutineContext().ensureActive()
                log.warn("The deletion of an account isn't complete. The next run tries it again.", e)
            }
        }
    }

    private suspend fun complete(deletion: AccountDeletion) {
        val account = deletion.accountId
        friends.deleteAccount(Uuid.parse(account), deletion.userName)

        val records = callBackend { catalog.listManualRecords(ListManualRecordsRequest { accountId = account }) }.recordIds
        // Another user can have the same record.
        val used = callBackend { library.findUsedRecords(FindUsedRecordsRequest { recordIds = records }) }.usedRecordIds
        callBackend(timeLimit = CATALOG_TIME_LIMIT) {
            catalog.deleteAccountData(DeleteAccountDataRequest {
                accountId = account
                keptRecordIds = used
            })
        }

        callBackend { imports.deleteAccountData(DeleteImportsRequest { accountId = account }) }
        callBackend { library.finishAccountDeletion(FinishAccountDeletionRequest { accountId = account }) }
        log.info("The deletion of an account is complete.")
    }

    private companion object {
        /** An account can have thousands of covers. After the limit, the next run continues with the rest. */
        val CATALOG_TIME_LIMIT = 5.minutes
        val log = LoggerFactory.getLogger(AccountDeletions::class.java)
    }
}
