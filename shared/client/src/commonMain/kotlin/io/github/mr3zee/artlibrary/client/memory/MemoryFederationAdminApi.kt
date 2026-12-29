package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.federation.AccountFederation
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.api.federation.InstanceKey
import io.github.mr3zee.artlibrary.api.federation.InstanceRule
import io.github.mr3zee.artlibrary.api.federation.KnownInstance
import io.github.mr3zee.artlibrary.api.federation.ProxyState
import io.github.mr3zee.artlibrary.api.federation.Reachability
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.federation.SelfTestCheck
import io.github.mr3zee.artlibrary.api.federation.SelfTestOutcome
import io.github.mr3zee.artlibrary.api.federation.SelfTestReason
import io.github.mr3zee.artlibrary.api.federation.SelfTestReport
import io.github.mr3zee.artlibrary.api.federation.SelfTestResult
import io.github.mr3zee.artlibrary.client.federation.FederationAdminApi
import io.github.mr3zee.artlibrary.domain.DomainPattern
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant

/** A rotation finishes at once, because the gateway serves its own document. The self-test has fixed results. */
internal class MemoryFederationAdminApi(
    private val state: MemoryState,
    private val friends: MemoryFriends,
    private val call: MemoryCalls,
    private val selfTestOutcome: SelfTestOutcome? = null,
    private val isFailing: () -> Boolean = { false },
) : FederationAdminApi {
    private var savedKeyId: String? = null

    /** The starts of the last self-tests, for their limit. */
    private val selfTests = ArrayDeque<Instant>()

    private suspend fun <T> administrator(action: () -> T): T = call {
        if (state.session().account.role != AccountRole.ADMINISTRATOR) {
            fail(403, ApiErrorCode.FORBIDDEN, "Only an administrator can change the contact with other instances.")
        }
        if (isFailing()) fail(503, ApiErrorCode.SERVICE_UNAVAILABLE, "The contact service doesn't answer.")
        friends.update()
        action()
    }

    override suspend fun getSettings(): FederationSettings = administrator { settings() }

    override suspend fun setMode(mode: FederationMode): FederationSettings = administrator {
        if (mode == FederationMode.UNKNOWN) badRequest("The mode is unknown.")
        if (mode != FederationMode.OFF) domain()
        friends.mode = mode
        settings()
    }

    override suspend fun addRule(list: RuleList, pattern: String): FederationSettings = administrator {
        if (list == RuleList.UNKNOWN) badRequest("The list is unknown.")
        val clean = DomainPattern.parse(pattern).orBadRequest()
        if (friends.ownDomain?.let(clean::matches) == true) fail(400, ApiErrorCode.BAD_REQUEST, "The entry has the domain of this instance.", ApiErrorReason.OWN_DOMAIN)
        if (friends.rules.none { it.list == list && it.pattern == clean.toString() }) {
            friends.rules += InstanceRule(state.nextId("rule"), list, clean.toString())
        }
        settings()
    }

    override suspend fun removeRule(ruleId: String): FederationSettings = administrator {
        if (!friends.rules.removeAll { it.id == ruleId }) notFound("This entry doesn't exist.")
        settings()
    }

    override suspend fun getAccounts(): List<AccountFederation> = administrator { accounts() }

    override suspend fun setAccountEnabled(accountId: String, enabled: Boolean): List<AccountFederation> = administrator {
        if (state.accounts.values.none { it.account.id == accountId }) notFound("This account doesn't exist.")
        if (enabled) friends.disabledAccounts -= accountId else friends.disabledAccounts += accountId
        accounts()
    }

    override suspend fun rotateKey(keyId: String): FederationSettings = administrator {
        domain()
        if (friends.mode == FederationMode.OFF) refuse(ApiErrorReason.MODE_OFF, "In the mode \"off\", the key can't change.")
        if (keyId != friends.ownKeyId) refuse(ApiErrorReason.KEY_CHANGED, "This isn't the current key. Load the settings again.")
        friends.changeOwnKey()
        settings()
    }

    override suspend fun finishKeyRotation(keyId: String): FederationSettings = administrator {
        domain()
        if (keyId != friends.ownKeyId) refuse(ApiErrorReason.NO_ROTATION, "No new key waits.")
        settings()
    }

    override suspend fun confirmKeyBackup(keyId: String): FederationSettings = administrator {
        domain()
        if (keyId != friends.ownKeyId) refuse(ApiErrorReason.KEY_CHANGED, "The key changed. Save the new key.")
        savedKeyId = keyId
        settings()
    }

    override suspend fun runSelfTest(): SelfTestReport = administrator {
        val domain = domain()
        val now = state.clock.now()
        while (selfTests.firstOrNull()?.let { now - it >= SELF_TEST_WINDOW } == true) selfTests.removeFirst()
        if (selfTests.size >= SELF_TESTS) fail(429, ApiErrorCode.TOO_MANY_REQUESTS, "Too many self-tests. Try again later.")
        selfTests += now
        SelfTestReport(
            results = SelfTestCheck.entries.filter { it != SelfTestCheck.UNKNOWN }.map(::testResult),
            outsideCommand = "curl --fail https://$domain/.well-known/art-library",
        )
    }

    private fun testResult(check: SelfTestCheck): SelfTestResult {
        if (check == SelfTestCheck.DOCUMENT && friends.mode == FederationMode.OFF) {
            return SelfTestResult(check, SelfTestOutcome.NOT_CHECKED, SelfTestReason.MODE_OFF)
        }
        val outcome = selfTestOutcome ?: when (check) {
            SelfTestCheck.CAA_RECORD -> SelfTestOutcome.WARNING
            SelfTestCheck.SOURCE_ADDRESS -> SelfTestOutcome.NOT_CHECKED
            else -> SelfTestOutcome.OK
        }
        val reason = when (outcome) {
            SelfTestOutcome.WARNING, SelfTestOutcome.FAILED -> problemOf(check)
            SelfTestOutcome.NOT_CHECKED -> SelfTestReason.NO_CONNECTION
            SelfTestOutcome.OK, SelfTestOutcome.PRIVATE_ADDRESS, SelfTestOutcome.UNKNOWN -> null
        }
        return SelfTestResult(check, outcome, reason)
    }

    private fun problemOf(check: SelfTestCheck): SelfTestReason = when (check) {
        SelfTestCheck.UNKNOWN -> SelfTestReason.UNKNOWN
        SelfTestCheck.DNS -> SelfTestReason.NO_ADDRESS
        SelfTestCheck.DOCUMENT -> SelfTestReason.DOCUMENT_NOT_VALID
        SelfTestCheck.CERTIFICATE -> SelfTestReason.CERTIFICATE_EXPIRED
        SelfTestCheck.HTTP2 -> SelfTestReason.NO_HTTP2
        SelfTestCheck.SIGNED_CALL -> SelfTestReason.REQUEST_REJECTED
        SelfTestCheck.INTERNAL_PORT_CLOSED -> SelfTestReason.INTERNAL_INTERFACE_PUBLIC
        SelfTestCheck.SOURCE_ADDRESS -> SelfTestReason.PROXY_NOT_TRUSTED
        SelfTestCheck.CLOCK -> SelfTestReason.CLOCK_SKEW
        SelfTestCheck.CAA_RECORD -> SelfTestReason.NO_CAA_RECORD
        SelfTestCheck.WEB_APP_PRIVATE -> SelfTestReason.WEB_APP_PUBLIC
    }

    private fun domain(): String =
        friends.ownDomain ?: refuse(ApiErrorReason.NO_DOMAIN, "This instance has no domain. Set FEDERATION_DOMAIN first.")

    private fun settings(): FederationSettings {
        val key = friends.ownKeyId?.let { id ->
            val document = """{"version":1,"domain":"${friends.ownDomain}","keys":[{"public_key":"demo"}]}"""
            InstanceKey(id, backupConfirmed = id == savedKeyId, document = document, currentSince = friends.ownKeySince)
        }
        val active = friends.records.filter { it.state == FriendshipState.ACTIVE }
        val known = active.mapNotNull { it.address.domain }.distinct().sorted().map { domain ->
            KnownInstance(
                domain = domain,
                reachability = if (friends.instances.isOnline(domain)) Reachability.REACHABLE else Reachability.NOT_REACHABLE,
                newLock = active.any { it.address.domain == domain && it.keyId != friends.instances.keyId(domain) },
            )
        }
        return FederationSettings(
            domain = friends.ownDomain,
            mode = friends.mode,
            key = key,
            rules = friends.rules.toList(),
            knownInstances = known,
            endpoint = friends.ownDomain?.let { "$it:443" },
            endpointsVersion = friends.ownDomain?.let { 1 },
            proxy = ProxyState.NO_PROBLEM,
        )
    }

    private fun accounts(): List<AccountFederation> = state.accounts.values.map { it.account }.map {
        AccountFederation(it.id, it.userName, it.displayName, enabled = it.id !in friends.disabledAccounts)
    }

    private companion object {
        /** The limit of the real service. */
        const val SELF_TESTS = 5
        val SELF_TEST_WINDOW = 10.minutes
    }
}
