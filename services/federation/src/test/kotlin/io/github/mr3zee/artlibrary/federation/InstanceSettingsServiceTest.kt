package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.READINESS
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.friends.v1.AddInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.ConfirmKeyBackupRequest
import io.github.mr3zee.artlibrary.friends.v1.FederationMode
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentRequest
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsRequest
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettings
import io.github.mr3zee.artlibrary.friends.v1.ListAccountRulesRequest
import io.github.mr3zee.artlibrary.friends.v1.RemoveInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.RuleList
import io.github.mr3zee.artlibrary.friends.v1.RunSelfTestRequest
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.SetFederationModeRequest
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse.ServingStatus
import io.grpc.health.v1.invoke
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.withService
import kotlin.io.path.createTempDirectory
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.uuid.Uuid
import io.github.mr3zee.artlibrary.federation.instance.FederationMode as FirstMode

/** `instance_settings.proto`, the configuration, and the start of the service. */
class InstanceSettingsServiceTest {
    private suspend fun TestFederation.get(): InstanceSettings =
        settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings

    private suspend fun TestFederation.set(mode: FederationMode): InstanceSettings =
        settings.setFederationMode(SetFederationModeRequest { this.mode = mode }).settings

    private suspend fun TestFederation.add(list: RuleList, pattern: String): InstanceSettings =
        settings.addInstanceRule(AddInstanceRuleRequest { this.list = list; this.pattern = pattern }).settings

    @Test
    fun instanceWithoutDomainIsOff() = federationTest {
        val start = get()
        assertEquals(FederationMode.OFF, start.mode)
        assertFalse(start.presence.hasDomain || start.presence.hasKey)
        assertEquals(start, set(FederationMode.OFF))
        for (mode in listOf(FederationMode.OPEN, FederationMode.ALLOWLIST)) {
            assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { set(mode) }
        }
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { set(FederationMode.UNSPECIFIED) }
        assertStatus(GrpcStatusCode.NOT_FOUND) { settings.getInstanceDocument(GetInstanceDocumentRequest {}) }
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { settings.startKeyRotation(StartKeyRotationRequest {}) }
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { settings.confirmKeyBackup(ConfirmKeyBackupRequest { keyId = "x" }) }
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { settings.runSelfTest(RunSelfTestRequest {}) }
    }

    @Test
    fun modeAndListsDecideAboutContact() = federationTest(domain = "a.example") {
        assertEquals("a.example" to FederationMode.OPEN, get().let { it.domain to it.mode })
        val ann = person("ann")
        suspend fun allowed(domain: String) = ann.send("kim@$domain").sentRequests.size
        suspend fun rejected(domain: String) = assertStatus(GrpcStatusCode.PERMISSION_DENIED) { ann.send("kim@$domain") }
        assertTrue(ann.view().otherInstancesAllowed)
        assertEquals(1, allowed("b.example"))

        add(RuleList.BLOCK, "*.c.example")
        rejected("c.example")
        rejected("sub.c.example")
        assertEquals(2, allowed("d.example"))

        assertEquals(FederationMode.ALLOWLIST, set(FederationMode.ALLOWLIST).mode)
        rejected("e.example")
        add(RuleList.ALLOW, "e.example")
        add(RuleList.ALLOW, "c.example")
        assertEquals(3, allowed("e.example"))
        // The block list wins.
        rejected("c.example")
        set(FederationMode.OFF)
        rejected("b.example")
        assertFalse(ann.view().otherInstancesAllowed)
        // A change of the mode ends nothing.
        assertEquals(3, ann.view().sentRequests.size)
    }

    @Test
    fun keepsTheLists() = federationTest(domain = "a.example") {
        add(RuleList.BLOCK, "b.example")
        add(RuleList.ALLOW, "b.example")
        val rules = add(RuleList.BLOCK, "b.example").rules
        assertEquals(listOf(RuleList.BLOCK to "b.example", RuleList.ALLOW to "b.example"), rules.map { it.list to it.pattern })
        for (pattern in listOf("", "b", "B.example", " b.example", "b.example:443", "a.example", "*.example", "*.a.example")) {
            assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { add(RuleList.BLOCK, pattern) }
        }
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { add(RuleList.UNSPECIFIED, "b.example") }

        val left = settings.removeInstanceRule(RemoveInstanceRuleRequest { ruleId = rules.first().id }).settings.rules
        assertEquals(rules.drop(1), left)
        for (id in listOf(rules.first().id, "wrong")) {
            assertStatus(GrpcStatusCode.NOT_FOUND) { settings.removeInstanceRule(RemoveInstanceRuleRequest { ruleId = id }) }
        }
        execute("INSERT INTO peer_rule (id, list, pattern) SELECT gen_random_uuid(), 'BLOCK', 'x' || n || '.example' FROM generate_series(1, 9999) n")
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { add(RuleList.BLOCK, "c.example") }
        assertEquals(10_000, add(RuleList.ALLOW, "b.example").rules.size)
    }

    @Test
    fun turnsFederationOffForAnAccount() = federationTest {
        val ann = person("ann")
        suspend fun disabled() = settings.listAccountRules(ListAccountRulesRequest {}).disabledAccountIds
        suspend fun set(id: String, isEnabled: Boolean) =
            settings.setAccountFederation(SetAccountFederationRequest { accountId = id; enabled = isEnabled })
        repeat(2) { set(ann.owner.id, false) }
        assertEquals(listOf(ann.owner.id), disabled())
        repeat(2) { set(ann.owner.id, true) }
        assertEquals(emptyList(), disabled())
        for (id in listOf("wrong", Uuid.random().toString())) assertStatus(GrpcStatusCode.NOT_FOUND) { set(id, false) }
    }

    // The start.

    @Test
    fun isHealthyAndReady() = federationTest {
        val health = client.withService<Health>()
        for (name in listOf("", READINESS)) {
            assertEquals(ServingStatus.SERVING, health.check(HealthCheckRequest { service = name }).status)
        }
    }

    @Test
    fun keepsTheFirstDomain() {
        val database = TestPostgres.createDatabase("federation")
        TestFederation(database = database).close()
        // The first start with a domain sets the mode.
        val keyFile = createTempDirectory("federation-test").resolve("instance.key")
        TestFederation("a.example", FirstMode.ALLOWLIST, database = database, keyFile = keyFile).use {
            runBlocking { assertEquals(FederationMode.ALLOWLIST, it.get().mode) }
        }
        TestFederation("a.example", FirstMode.OPEN, database = database, keyFile = keyFile).use {
            runBlocking { assertEquals(FederationMode.ALLOWLIST, it.get().mode) }
        }
        for (domain in listOf("b.example", null)) {
            val message = assertFailsWith<StartupException> { TestFederation(domain, database = database) }.message
            assertTrue("a.example" in message.orEmpty(), message)
        }
    }

    @Test
    fun readsTheConfiguration() {
        fun config(vararg values: Pair<String, String>) =
            FederationConfig.fromEnvironment(Environment(mapOf("FEDERATION_DB_PASSWORD" to "secret") + values))
        val default = config()
        assertEquals(LOOPBACK to 8483, default.grpc.host to default.grpc.port)
        assertEquals("jdbc:postgresql://localhost:15432/federation" to "federation", default.grpc.database.let { it.jdbcUrl to it.user })
        assertEquals("127.0.0.1:8482" to "127.0.0.1:8481", default.libraryAddress to default.catalogAddress)
        assertEquals(null to FirstMode.OFF, default.domain to default.firstMode)
        val custom = config("FEDERATION_DOMAIN" to "a.example", "FEDERATION_MODE" to "allowlist", "LIBRARY_ADDRESS" to "library:1")
        assertEquals(Triple("a.example", FirstMode.ALLOWLIST, "library:1"), Triple(custom.domain, custom.firstMode, custom.libraryAddress))
        assertFailsWith<StartupException> { config("FEDERATION_DOMAIN" to "A.example") }
        assertFailsWith<StartupException> { config("FEDERATION_MODE" to "maybe") }
        assertEquals(64 to 16, default.visitMemoryMib to config("FEDERATION_VISIT_MEMORY_MIB" to "16").visitMemoryMib)
        for (size in listOf("15", "x")) assertFailsWith<StartupException> { config("FEDERATION_VISIT_MEMORY_MIB" to size) }
        assertFailsWith<StartupException> { FederationConfig.fromEnvironment(Environment(emptyMap())) }
    }

    @Test
    fun readsTheConfigurationForOtherInstances() {
        fun config(vararg values: Pair<String, String>) =
            FederationConfig.fromEnvironment(Environment(mapOf("FEDERATION_DB_PASSWORD" to "secret") + values))
        val default = config()
        assertEquals(Triple(LOOPBACK, 8484, null), Triple(default.externalHost, default.externalPort, default.publicEndpoint))
        assertTrue(default.hasSourceLimits && !default.allowsPrivateAddresses && default.trustedProxies.isEmpty() && !default.isWebAppPublic)
        assertTrue(config("WEB_APP_PUBLIC" to "true").isWebAppPublic)
        assertFailsWith<StartupException> { config("WEB_APP_PUBLIC" to "yes") }
        val custom = config(
            "FEDERATION_PUBLIC_ENDPOINT" to "books.example.org:8443", "FEDERATION_TRUSTED_PROXIES" to "10.0.0.2, 10.1.0.0/16",
            "FEDERATION_SOURCE_LIMITS" to "off", "FEDERATION_ALLOW_PRIVATE_ADDRESSES" to "true", "FEDERATION_KEY_FILE" to "/x/key",
        )
        assertEquals("books.example.org" to 8443, custom.publicEndpoint?.let { it.host.toString() to it.port })
        assertEquals(listOf("10.0.0.2/32", "10.1.0.0/16"), custom.trustedProxies.map { it.toString() })
        assertTrue(!custom.hasSourceLimits && custom.allowsPrivateAddresses && custom.keyFile.toString() == "/x/key")
        assertEquals(443, config("FEDERATION_PUBLIC_ENDPOINT" to "books.example.org").publicEndpoint?.port)
        // A mistake never opens more than the default.
        for ((name, value) in listOf(
            "FEDERATION_PUBLIC_ENDPOINT" to "books.example.org:80", "FEDERATION_PUBLIC_ENDPOINT" to "1.2.3.4", "FEDERATION_TRUSTED_PROXIES" to "caddy",
            "FEDERATION_TRUSTED_PROXIES" to "0.0.0.0/0", "FEDERATION_TRUSTED_PROXIES" to "10.0.0.2,::/8",
            "FEDERATION_SOURCE_LIMITS" to "false", "FEDERATION_ALLOW_PRIVATE_ADDRESSES" to "yes", "FEDERATION_CA_FILE" to "/missing.pem",
            "FEDERATION_DOMAIN" to "a.1x",
        )) assertFailsWith<StartupException>("$name=$value") { config(name to value) }
    }
}
