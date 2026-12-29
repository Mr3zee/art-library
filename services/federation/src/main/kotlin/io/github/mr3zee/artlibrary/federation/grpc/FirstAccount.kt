package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.common.callBackend
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.slf4j.LoggerFactory

/**
 * Tells if this instance has an account. The first account becomes the administrator, so the port for other instances answers nobody before
 * it. An administrator can't delete the own account, so one account always stays, and the questions end after the first yes.
 */
internal class FirstAccount(private val accounts: AccountService) : AutoCloseable {
    @Volatile
    var exists = false
        private set
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** The first question is before the return, so a restart doesn't reject the friends when `library` runs. */
    fun start() {
        runBlocking { check() }
        scope.launch {
            while (!exists) {
                delay(PAUSE)
                check()
            }
        }
    }

    /** An own user called this service. So the first request to another instance doesn't have to wait for the next question. */
    fun found() {
        exists = true
    }

    private suspend fun check() {
        try {
            if (callBackend(timeLimit = TIME_LIMIT) { accounts.getInstanceInfo(GetInstanceInfoRequest {}) }.hasAccounts) found()
        } catch (e: Exception) {
            // The timeout of a call is also a CancellationException.
            currentCoroutineContext().ensureActive()
            log.debug("`library` doesn't tell if an account exists", e)
        }
    }

    override fun close() = scope.cancel()

    private companion object {
        val PAUSE = 2.seconds
        val TIME_LIMIT = 2.seconds
        val log = LoggerFactory.getLogger(FirstAccount::class.java)
    }
}
