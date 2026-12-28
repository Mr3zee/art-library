package io.github.mr3zee.artlibrary.client.suite

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.api.federation.ProxyState
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.federation.SelfTestCheck
import io.github.mr3zee.artlibrary.api.federation.SelfTestOutcome
import io.github.mr3zee.artlibrary.api.federation.SelfTestReason
import io.github.mr3zee.artlibrary.client.GatewayApi
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.minutes

/** The rules of the administrator (P-052). The tests need no other instance. */
abstract class FederationAdminApiSuite : GatewaySuite() {
    /** Creates a gateway as [newGateway] does, for an instance with the domain `a.example`. */
    protected abstract fun newFederatedGateway(): GatewayApi

    private val gateway by lazy { newFederatedGateway() }
    private val federation get() = gateway.federation

    private suspend fun register(name: String, gateway: GatewayApi = this.gateway) =
        gateway.auth.register(RegisterRequest(name, "correct horse", name))

    private fun test(block: suspend () -> Unit) = run {
        register("ann")
        block()
    }

    private suspend fun assertContact(isAllowed: Boolean, address: String) {
        if (isAllowed) gateway.friends.sendRequest(address)
        else assertError(403, ApiErrorCode.FEDERATION_NOT_ALLOWED) { gateway.friends.sendRequest(address) }
    }

    @Test
    fun onlyAdministratorHasAccess() = test {
        val before = federation.addRule(RuleList.BLOCK, "b.example")
        val ann = gateway.auth.me().id
        register("bob")
        val calls = listOf<suspend () -> Unit>(
            { federation.getSettings() },
            { federation.setMode(FederationMode.OFF) },
            { federation.addRule(RuleList.BLOCK, "c.example") },
            { federation.removeRule(before.rules.single().id) },
            { federation.getAccounts() },
            { federation.setAccountEnabled(ann, false) },
            { federation.rotateKey(before.key?.id.orEmpty()) },
            { federation.finishKeyRotation(before.key?.id.orEmpty()) },
            { federation.confirmKeyBackup(before.key?.id.orEmpty()) },
            { federation.runSelfTest() },
        )
        for (call in calls) assertError(403, ApiErrorCode.FORBIDDEN, call = call)
        gateway.auth.login(LoginRequest("ann", "correct horse"))
        assertEquals(before, federation.getSettings())
        assertTrue(federation.getAccounts().all { it.enabled })
    }

    @Test
    fun instanceWithoutDomainStaysOff() = run {
        val gateway = newGateway()
        register("ann", gateway)
        assertEquals(FederationSettings(mode = FederationMode.OFF, proxy = ProxyState.NO_PROBLEM), gateway.federation.getSettings())
        assertRefused(ApiErrorReason.NO_DOMAIN) { gateway.federation.setMode(FederationMode.OPEN) }
        assertRefused(ApiErrorReason.NO_DOMAIN) { gateway.federation.rotateKey("wrong") }
        assertRefused(ApiErrorReason.NO_DOMAIN) { gateway.federation.finishKeyRotation("wrong") }
        assertRefused(ApiErrorReason.NO_DOMAIN) { gateway.federation.confirmKeyBackup("wrong") }
        assertRefused(ApiErrorReason.NO_DOMAIN) { gateway.federation.runSelfTest() }
        assertEquals(FederationMode.OFF, gateway.federation.setMode(FederationMode.OFF).mode)
    }

    @Test
    fun addressHasTheDomain() = test {
        val friends = gateway.friends.getFriends()
        assertEquals("ann@a.example" to true, friends.ownAddress to friends.otherInstancesAllowed)
        assertError(400, ApiErrorCode.INVALID_ADDRESS) { gateway.friends.sendRequest("ann@a.example") }
        // Both forms mean the user of this instance.
        gateway.friends.sendRequest("bob")
        val requests = gateway.friends.sendRequest("bob@a.example").sentRequests
        assertEquals(listOf("bob@a.example"), requests.map { it.address })
        assertTrue(gateway.friends.createInvite().link.startsWith("https://a.example/invite#to=ann@a.example&key="))
    }

    @Test
    fun modesAndListsDecideAboutContact() = test {
        assertEquals(FederationMode.OPEN, federation.getSettings().mode)
        assertContact(true, "kim@b.example")

        federation.addRule(RuleList.BLOCK, "*.evil.example")
        assertContact(false, "kim@evil.example")
        assertContact(false, "kim@a.evil.example")
        assertContact(true, "kim@notevil.example")

        federation.addRule(RuleList.ALLOW, "good.example")
        federation.setMode(FederationMode.ALLOWLIST)
        assertContact(true, "kim@good.example")
        assertContact(false, "lee@b.example")
        assertContact(false, "kim@a.good.example")

        // The block list wins.
        federation.addRule(RuleList.BLOCK, "good.example")
        assertContact(false, "lee@good.example")

        federation.setMode(FederationMode.OFF)
        assertContact(false, "lee@b.example")
        // A second request changes nothing, but the rules of the administrator apply first.
        assertContact(false, "kim@b.example")
        assertFalse(gateway.friends.getFriends().otherInstancesAllowed)
        gateway.friends.sendRequest("bob")
    }

    @Test
    fun changesLists() = test {
        federation.addRule(RuleList.BLOCK, "b.example")
        val rules = federation.addRule(RuleList.BLOCK, "b.example").rules
        assertEquals(listOf(RuleList.BLOCK to "b.example"), rules.map { it.list to it.pattern })
        for (pattern in listOf("", "B.example", "example", "https://b.example", "a.example", "*.example")) {
            assertError(400, ApiErrorCode.BAD_REQUEST) { federation.addRule(RuleList.BLOCK, pattern) }
        }
        assertEquals(emptyList(), federation.removeRule(rules.single().id).rules)
        assertError(404, ApiErrorCode.NOT_FOUND) { federation.removeRule(rules.single().id) }
    }

    @Test
    fun turnsOffOneAccount() = test {
        val ann = gateway.auth.me().id
        assertEquals(listOf("ann" to true), federation.getAccounts().map { it.userName to it.enabled })
        assertEquals(false, federation.setAccountEnabled(ann, false).single().enabled)
        assertContact(false, "kim@b.example")
        assertFalse(gateway.friends.getFriends().otherInstancesAllowed)
        gateway.friends.sendRequest("bob")
        assertEquals(true, federation.setAccountEnabled(ann, true).single().enabled)
        assertContact(true, "kim@b.example")
        assertError(404, ApiErrorCode.NOT_FOUND) { federation.setAccountEnabled("wrong", false) }
    }

    @Test
    fun asksForBackupAfterRotation() = test {
        val old = assertNotNull(federation.getSettings().key)
        assertFalse(old.backupConfirmed)
        assertTrue(assertNotNull(federation.confirmKeyBackup(old.id).key).backupConfirmed)

        // A real instance finishes the rotation later, when its document has the new key.
        val new = assertNotNull(federation.rotateKey(old.id).key)
        assertTrue(new.rotationWaits || new.id != old.id && !new.backupConfirmed)
        if (!new.rotationWaits) assertRefused(ApiErrorReason.KEY_CHANGED) { federation.confirmKeyBackup(old.id) }
        assertNotEquals("", new.document)
    }

    @Test
    fun rotatesOnlyFromTheCurrentKey() = test {
        val old = assertNotNull(federation.getSettings().key)
        assertRefused(ApiErrorReason.KEY_CHANGED) { federation.rotateKey("wrong") }
        federation.setMode(FederationMode.OFF)
        assertRefused(ApiErrorReason.MODE_OFF) { federation.rotateKey(old.id) }
        assertEquals(old, federation.setMode(FederationMode.OPEN).key)

        val new = assertNotNull(federation.rotateKey(old.id).key)
        // A second click makes no second key.
        if (!new.rotationWaits) assertRefused(ApiErrorReason.KEY_CHANGED) { federation.rotateKey(old.id) }
        assertEquals(new.id to new.nextKeyId, assertNotNull(federation.getSettings().key).let { it.id to it.nextKeyId })
    }

    @Test
    fun selfTestHasEachCheck() = test {
        val report = federation.runSelfTest()
        assertEquals(SelfTestCheck.entries - SelfTestCheck.UNKNOWN, report.results.map { it.check })
        for (result in report.results) {
            assertNotEquals(SelfTestOutcome.UNKNOWN, result.outcome, "$result")
            val hasReason = result.outcome != SelfTestOutcome.OK && result.outcome != SelfTestOutcome.PRIVATE_ADDRESS
            assertEquals(hasReason, result.reason != null && result.reason != SelfTestReason.UNKNOWN, "$result")
        }
        assertTrue("https://a.example/.well-known/art-library" in report.outsideCommand)
    }

    @Test
    fun selfTestHasALimit() = test {
        repeat(5) { federation.runSelfTest() }
        assertError(429, ApiErrorCode.TOO_MANY_REQUESTS) { federation.runSelfTest() }
        clock.advance(10.minutes)
        federation.runSelfTest()
    }

    @Test
    fun finishesNoRotationThatDoesNotWait() = test {
        val key = assertNotNull(federation.getSettings().key)
        assertEquals(null, key.nextKeyId)
        assertRefused(ApiErrorReason.NO_ROTATION) { federation.finishKeyRotation("wrong") }
        assertEquals(key, federation.finishKeyRotation(key.id).key)
    }

    @Test
    fun showsTheEndpoint() = test {
        val settings = federation.getSettings()
        assertEquals("a.example", settings.domain)
        assertTrue(assertNotNull(settings.endpoint).substringBefore(':').endsWith("a.example"))
        assertTrue(assertNotNull(settings.endpointsVersion) > 0)
        assertEquals(ProxyState.NO_PROBLEM, settings.proxy)
    }
}
