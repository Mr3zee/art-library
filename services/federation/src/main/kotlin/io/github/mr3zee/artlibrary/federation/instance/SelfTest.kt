package io.github.mr3zee.artlibrary.federation.instance

import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.federation.AddressState
import io.github.mr3zee.artlibrary.common.federation.CaaState
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.HandshakeState
import io.github.mr3zee.artlibrary.common.federation.OwnCallResult
import io.github.mr3zee.artlibrary.common.federation.OwnEndpointProbes
import io.github.mr3zee.artlibrary.common.federation.OwnHost
import io.github.mr3zee.artlibrary.common.federation.PublicState
import io.github.mr3zee.artlibrary.common.federation.SourceState
import io.github.mr3zee.artlibrary.federation.ErrorKind
import io.github.mr3zee.artlibrary.federation.fail
import java.time.LocalDate
import java.util.concurrent.ConcurrentHashMap
import kotlin.time.Clock
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withTimeoutOrNull

/** The checks in "Self-test" of `docs/federation.md`, in the order of the report. */
internal enum class Check {
    DNS, DOCUMENT, CERTIFICATE, HTTP2, SIGNED_CALL, INTERNAL_PORT_CLOSED, SOURCE_ADDRESS, CLOCK, CAA_RECORD, WEB_APP_PRIVATE,
}

internal enum class Outcome { OK, WARNING, FAILED, NOT_CHECKED, PRIVATE_ADDRESS }

/** All reasons that a report can have. `instance_settings.proto` explains each one. */
internal enum class Reason {
    NO_ADDRESS, FORBIDDEN_ADDRESS, TOO_MANY_ADDRESSES, NO_CONNECTION, TIMEOUT, DNS_NOT_OK, MODE_OFF, HTTP_STATUS, DOCUMENT_NOT_VALID,
    OTHER_KEY, OTHER_ENDPOINT, ENDPOINT_NOT_SIGNED, CERTIFICATE_EXPIRED, CERTIFICATE_NOT_VALID, TLS_FAILED, NO_HTTP2, WRONG_SERVICE,
    REQUEST_REJECTED, ANSWER_NOT_SIGNED, INTERNAL_INTERFACE_PUBLIC, PROXY_NOT_TRUSTED, CLIENT_NOT_NAMED, SHARED_SOURCE,
    SOURCE_LIMITS_OFF, CLOCK_SKEW, NO_CAA_RECORD, CAA_WITHOUT_ACCOUNT, WEB_APP_PUBLIC,
}

/** @property reason `null` for [Outcome.OK] and [Outcome.PRIVATE_ADDRESS] */
internal data class CheckResult(val outcome: Outcome, val reason: Reason? = null)

/**
 * Checks from inside what another instance needs. It has no parameter for a target: [probes] has the hosts of the configuration.
 *
 * @param mode the current mode of the instance
 * @param skewDays the last day of each stored error about the clock
 * @param isWebAppPublic the administrator wants the web app on the public address
 */
internal class SelfTest(
    private val keys: OwnKeys,
    private val probes: OwnEndpointProbes,
    private val clock: Clock,
    private val mode: suspend () -> FederationMode,
    private val skewDays: suspend () -> List<LocalDate>,
    private val isWebAppPublic: Boolean = false,
) {
    private val running = Mutex()

    /** The starts of the last self-tests. Only the owner of [running] uses it. */
    private val starts = ArrayDeque<Instant>()

    /** @throws io.github.mr3zee.artlibrary.federation.RequestException when another one runs, or after too many of them */
    suspend fun run(): Map<Check, CheckResult> {
        if (!running.tryLock()) fail(ErrorKind.LIMIT_REACHED, "Another self-test runs. Wait for its end.", RefusalReason.SELF_TEST_RUNS)
        try {
            val now = clock.now()
            // A start in the future is from the time before a change of the clock.
            starts.removeAll { now - it !in 0.seconds..<WINDOW }
            if (starts.size >= MAX_STARTS) fail(ErrorKind.LIMIT_REACHED, "Too many self-tests. Try again in 10 minutes.")
            starts += now
            return Run().results()
        } finally {
            running.unlock()
        }
    }

    private inner class Run {
        private val results = ConcurrentHashMap<Check, CheckResult>()

        /** A check without a result at the end of the time is not checked. */
        suspend fun results(): Map<Check, CheckResult> {
            withTimeoutOrNull(TIME) { runAll() }
            return Check.entries.associateWith { results[it] ?: CheckResult(Outcome.NOT_CHECKED, Reason.TIMEOUT) }
        }

        private suspend fun runAll() = coroutineScope {
            launch { results[Check.CLOCK] = clock() }
            launch { results[Check.CAA_RECORD] = caa() }
            val documentHost = async { probes.address(OwnHost.DOCUMENT) }
            val endpointHost = async { probes.address(OwnHost.ENDPOINT) }
            results[Check.DNS] = worst(dns(documentHost.await()), dns(endpointHost.await()))
            launch { results[Check.DOCUMENT] = withAddress(documentHost.await()) { document() } }
            launch { results[Check.WEB_APP_PRIVATE] = withAddress(documentHost.await()) { webApp(endpointHost.await()) } }
            launch { endpoint(endpointHost.await()) }
        }

        private fun dns(state: AddressState): CheckResult = when (state) {
            AddressState.PUBLIC -> CheckResult(Outcome.OK)
            AddressState.PRIVATE -> CheckResult(Outcome.PRIVATE_ADDRESS)
            AddressState.FORBIDDEN -> CheckResult(Outcome.FAILED, Reason.FORBIDDEN_ADDRESS)
            AddressState.TOO_MANY -> CheckResult(Outcome.FAILED, Reason.TOO_MANY_ADDRESSES)
            AddressState.NONE -> CheckResult(Outcome.FAILED, Reason.NO_ADDRESS)
        }

        /** Without an address that is allowed, no check connects. */
        private suspend fun withAddress(state: AddressState, check: suspend () -> CheckResult): CheckResult = when (state) {
            AddressState.PUBLIC -> check()
            AddressState.PRIVATE -> CheckResult(Outcome.PRIVATE_ADDRESS)
            else -> CheckResult(Outcome.NOT_CHECKED, Reason.DNS_NOT_OK)
        }

        private suspend fun document(): CheckResult {
            val isOff = mode() == FederationMode.OFF
            return when (val load = probes.document()) {
                is DocumentLoad.Loaded -> keys.problemOf(load.document)?.let { CheckResult(Outcome.FAILED, it) } ?: CheckResult(Outcome.OK)
                is DocumentLoad.Failed -> when (load.problem) {
                    // In the mode OFF, the gateway answers 404. The connection and the certificate work, and nobody can check the content yet.
                    DocumentLoad.Problem.STATUS -> if (isOff) CheckResult(Outcome.NOT_CHECKED, Reason.MODE_OFF) else CheckResult(Outcome.FAILED, Reason.HTTP_STATUS)
                    DocumentLoad.Problem.CONTENT -> CheckResult(Outcome.FAILED, Reason.DOCUMENT_NOT_VALID)
                    DocumentLoad.Problem.TIMEOUT -> CheckResult(Outcome.NOT_CHECKED, Reason.TIMEOUT)
                    // The loader has one problem for the connection and for TLS.
                    DocumentLoad.Problem.CONNECTION -> tls(probes.handshake(OwnHost.DOCUMENT)) ?: CheckResult(Outcome.FAILED, Reason.TLS_FAILED)
                    else -> CheckResult(Outcome.NOT_CHECKED, Reason.DNS_NOT_OK)
                }
            }
        }

        /** Returns `null` when the certificate is valid. */
        private fun tls(state: HandshakeState): CheckResult? = when (state) {
            HandshakeState.HTTP2, HandshakeState.NO_HTTP2 -> null
            // The router can be the reason, so it isn't a failure.
            HandshakeState.NO_CONNECTION -> CheckResult(Outcome.NOT_CHECKED, Reason.NO_CONNECTION)
            HandshakeState.TIMEOUT -> CheckResult(Outcome.NOT_CHECKED, Reason.TIMEOUT)
            HandshakeState.CERTIFICATE_EXPIRED -> CheckResult(Outcome.FAILED, Reason.CERTIFICATE_EXPIRED)
            HandshakeState.CERTIFICATE_NOT_VALID -> CheckResult(Outcome.FAILED, Reason.CERTIFICATE_NOT_VALID)
            HandshakeState.TLS_FAILED -> CheckResult(Outcome.FAILED, Reason.TLS_FAILED)
        }

        private suspend fun endpoint(address: AddressState) {
            val calls = listOf(Check.HTTP2, Check.SIGNED_CALL, Check.INTERNAL_PORT_CLOSED, Check.SOURCE_ADDRESS)
            var state = HandshakeState.TIMEOUT
            val certificate = withAddress(address) {
                state = probes.handshake(OwnHost.ENDPOINT)
                tls(state) ?: CheckResult(Outcome.OK)
            }
            results[Check.CERTIFICATE] = certificate
            if (certificate.outcome != Outcome.OK) {
                val result = if (certificate.outcome == Outcome.PRIVATE_ADDRESS) certificate else CheckResult(Outcome.NOT_CHECKED, certificate.reason)
                for (check in calls) results[check] = result
                return
            }
            if (state != HandshakeState.HTTP2) {
                results[Check.HTTP2] = CheckResult(Outcome.FAILED, Reason.NO_HTTP2)
                for (check in calls - Check.HTTP2) results[check] = CheckResult(Outcome.NOT_CHECKED, Reason.NO_HTTP2)
                return
            }
            results[Check.HTTP2] = CheckResult(Outcome.OK)
            coroutineScope {
                launch { results[Check.INTERNAL_PORT_CLOSED] = internalInterface() }
                val call = probes.signedCall()
                results[Check.SIGNED_CALL] = signedCall(call)
                results[Check.SOURCE_ADDRESS] = source(call)
            }
        }

        private fun signedCall(call: OwnCallResult): CheckResult = when (call.outcome) {
            OwnCallResult.Outcome.SIGNED -> CheckResult(Outcome.OK)
            OwnCallResult.Outcome.ANSWER_NOT_SIGNED -> CheckResult(Outcome.FAILED, Reason.ANSWER_NOT_SIGNED)
            OwnCallResult.Outcome.REJECTED -> CheckResult(Outcome.FAILED, Reason.REQUEST_REJECTED)
            OwnCallResult.Outcome.WRONG_SERVICE -> CheckResult(Outcome.FAILED, Reason.WRONG_SERVICE)
            OwnCallResult.Outcome.TIMEOUT -> CheckResult(Outcome.NOT_CHECKED, Reason.TIMEOUT)
        }

        private fun source(call: OwnCallResult): CheckResult {
            // Without the limits, a shared source is expected.
            if (call.source == SourceState.NOT_USED) return CheckResult(Outcome.WARNING, Reason.SOURCE_LIMITS_OFF)
            if (probes.hasSharedSource) return CheckResult(Outcome.FAILED, Reason.SHARED_SOURCE)
            return when (call.source) {
                SourceState.CLIENT -> CheckResult(Outcome.OK)
                SourceState.PROXY_NOT_TRUSTED -> CheckResult(Outcome.FAILED, Reason.PROXY_NOT_TRUSTED)
                SourceState.CLIENT_NOT_NAMED -> CheckResult(Outcome.FAILED, Reason.CLIENT_NOT_NAMED)
                else -> CheckResult(Outcome.NOT_CHECKED, signedCall(call).reason)
            }
        }

        private suspend fun internalInterface(): CheckResult = when (probes.internalInterface()) {
            PublicState.CLOSED -> CheckResult(Outcome.OK)
            PublicState.OPEN -> CheckResult(Outcome.FAILED, Reason.INTERNAL_INTERFACE_PUBLIC)
            null -> CheckResult(Outcome.NOT_CHECKED, Reason.NO_CONNECTION)
        }

        /** The service stores only the day of an error, so "24 hours" is today and yesterday. */
        private suspend fun clock(): CheckResult {
            val yesterday = LocalDate.ofEpochDay(clock.now().epochSeconds.floorDiv(SECONDS_OF_DAY) - 1)
            return if (skewDays().any { it >= yesterday }) CheckResult(Outcome.FAILED, Reason.CLOCK_SKEW) else CheckResult(Outcome.OK)
        }

        private suspend fun caa(): CheckResult = worst(caa(probes.caa(OwnHost.DOCUMENT)), caa(probes.caa(OwnHost.ENDPOINT)))

        private fun caa(state: CaaState): CheckResult = when (state) {
            CaaState.WITH_ACCOUNT -> CheckResult(Outcome.OK)
            CaaState.WITHOUT_ACCOUNT -> CheckResult(Outcome.WARNING, Reason.CAA_WITHOUT_ACCOUNT)
            CaaState.NO_RECORD -> CheckResult(Outcome.WARNING, Reason.NO_CAA_RECORD)
            CaaState.NOT_KNOWN -> CheckResult(Outcome.NOT_CHECKED, Reason.DNS_NOT_OK)
        }

        /** Without `WEB_APP_PUBLIC`, a public web app can still be on purpose, so this is only a warning. */
        private suspend fun webApp(endpoint: AddressState): CheckResult {
            suspend fun check(target: OwnHost) = when (probes.webApp(target)) {
                PublicState.CLOSED -> CheckResult(Outcome.OK)
                PublicState.OPEN -> if (isWebAppPublic) CheckResult(Outcome.OK) else CheckResult(Outcome.WARNING, Reason.WEB_APP_PUBLIC)
                null -> CheckResult(Outcome.NOT_CHECKED, Reason.NO_CONNECTION)
            }
            // Another port than the one for other instances, for example with a public address in WEB_APP_ADDRESS.
            suspend fun checkPrivatePort() =
                if (!isWebAppPublic && probes.hasWebAppOnItsPort()) CheckResult(Outcome.WARNING, Reason.WEB_APP_PUBLIC) else CheckResult(Outcome.OK)
            return worst(check(OwnHost.DOCUMENT), withAddress(endpoint) { worst(check(OwnHost.ENDPOINT), checkPrivatePort()) })
        }

        /** [first] wins when both are equal. A failure or a warning is more useful than a check that didn't run. */
        private fun worst(first: CheckResult, second: CheckResult): CheckResult {
            val order = listOf(Outcome.FAILED, Outcome.WARNING, Outcome.PRIVATE_ADDRESS, Outcome.NOT_CHECKED, Outcome.OK)
            return listOf(first, second).minBy { order.indexOf(it.outcome) }
        }
    }

    private companion object {
        const val MAX_STARTS = 5
        val WINDOW = 10.minutes

        /** The contract has 25 seconds for the call. */
        val TIME = 23.seconds
        const val SECONDS_OF_DAY = 86_400L
    }
}
