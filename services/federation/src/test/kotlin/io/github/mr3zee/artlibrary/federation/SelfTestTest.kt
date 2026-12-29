package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.federation.EndpointResolver
import io.github.mr3zee.artlibrary.common.federation.FederationReason
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.Network
import io.github.mr3zee.artlibrary.common.federation.OwnCalls
import io.github.mr3zee.artlibrary.common.federation.RequestSigner
import io.github.mr3zee.artlibrary.common.federation.TestAddresses
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.common.grpcServer
import io.github.mr3zee.artlibrary.federation.instance.Check
import io.github.mr3zee.artlibrary.federation.instance.CheckResult
import io.github.mr3zee.artlibrary.federation.instance.FederationMode
import io.github.mr3zee.artlibrary.federation.instance.Outcome
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.github.mr3zee.artlibrary.federation.instance.Reason
import io.github.mr3zee.artlibrary.federation.instance.SelfTest
import io.github.mr3zee.artlibrary.federation.remote.CallFailure
import io.github.mr3zee.artlibrary.federation.remote.Destination
import io.github.mr3zee.artlibrary.federation.remote.PublicNetwork
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesRequest
import io.github.mr3zee.artlibrary.federation.v1.InstanceService
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.FederationMode as ProtoFederationMode
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentRequest
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsRequest
import io.github.mr3zee.artlibrary.friends.v1.RunSelfTestRequest
import io.github.mr3zee.artlibrary.friends.v1.RunSelfTestResponse
import io.github.mr3zee.artlibrary.friends.v1.SelfTestCheck
import io.github.mr3zee.artlibrary.friends.v1.SelfTestCheck.CAA_RECORD
import io.github.mr3zee.artlibrary.friends.v1.SelfTestCheck.CERTIFICATE
import io.github.mr3zee.artlibrary.friends.v1.SelfTestCheck.CLOCK
import io.github.mr3zee.artlibrary.friends.v1.SelfTestCheck.DNS
import io.github.mr3zee.artlibrary.friends.v1.SelfTestCheck.DOCUMENT
import io.github.mr3zee.artlibrary.friends.v1.SelfTestCheck.HTTP2
import io.github.mr3zee.artlibrary.friends.v1.SelfTestCheck.INTERNAL_PORT_CLOSED
import io.github.mr3zee.artlibrary.friends.v1.SelfTestCheck.SIGNED_CALL
import io.github.mr3zee.artlibrary.friends.v1.SelfTestCheck.SOURCE_ADDRESS
import io.github.mr3zee.artlibrary.friends.v1.SelfTestCheck.WEB_APP_PRIVATE
import io.github.mr3zee.artlibrary.friends.v1.SelfTestOutcome
import io.github.mr3zee.artlibrary.friends.v1.SelfTestReason
import io.github.mr3zee.artlibrary.friends.v1.SetFederationModeRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.opentelemetry.api.OpenTelemetry
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Clock
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.RpcServer
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.registerService
import kotlinx.rpc.withService
import org.junit.jupiter.api.Tag

private typealias Report = Map<SelfTestCheck, Pair<SelfTestOutcome, SelfTestReason?>>

private val OK = SelfTestOutcome.OK to null
private fun failed(reason: SelfTestReason) = SelfTestOutcome.FAILED to reason
private fun notChecked(reason: SelfTestReason) = SelfTestOutcome.NOT_CHECKED to reason

/** The self-test through a reverse proxy with TLS. `OwnEndpointProbesTest` has the cases of one connection. */
class SelfTestTest {
    private val instances = TlsInstances(listOf("a.example"))

    private suspend fun TestFederation.selfTest(): RunSelfTestResponse = settings.runSelfTest(RunSelfTestRequest {})

    private fun RunSelfTestResponse.toMap(): Report {
        assertEquals(SelfTestCheck.entries.filter { it != SelfTestCheck.UNSPECIFIED }, results.map { it.check })
        return results.associate { it.check to (it.outcome to it.reason.takeIf { _ -> it.presence.hasReason }) }
    }

    /** What the test finds with a correct setup, except for the header of the proxy. */
    private val good: Report = mapOf(
        DNS to OK, DOCUMENT to OK, CERTIFICATE to OK, HTTP2 to OK, SIGNED_CALL to OK, INTERNAL_PORT_CLOSED to OK,
        // The proxy of the test sends no `X-Forwarded-For`.
        SOURCE_ADDRESS to failed(SelfTestReason.PROXY_NOT_TRUSTED),
        CLOCK to OK, CAA_RECORD to (SelfTestOutcome.WARNING to SelfTestReason.NO_CAA_RECORD), WEB_APP_PRIVATE to OK,
    )

    private fun test(
        protocol: String = "h2",
        configure: (FederationConfig) -> FederationConfig = { it },
        block: suspend CoroutineScope.(TlsInstances.Instance) -> Unit,
    ) = instances.Instance("a.example", protocol = protocol, configure = configure).use { runBlocking { block(it) } }

    @Test
    fun checksACorrectInstance() = test { instance ->
        val report = instance.service.selfTest()
        assertEquals(good, report.toMap())
        assertEquals("curl --fail https://a.example/.well-known/art-library", report.outsideCommand)
    }

    @Test
    fun aPublicWebAppIsFineOnlyOnPurpose() {
        test { instance ->
            instance.hasPublicWebApp = true
            assertEquals(SelfTestOutcome.WARNING to SelfTestReason.WEB_APP_PUBLIC, instance.service.selfTest().toMap()[WEB_APP_PRIVATE])
        }
        test(configure = { it.copy(isWebAppPublic = true) }) { instance ->
            instance.hasPublicWebApp = true
            assertEquals(OK, instance.service.selfTest().toMap()[WEB_APP_PRIVATE])
        }
    }

    /** With a public address in `WEB_APP_ADDRESS`, only the port of the web app shows it. */
    @Test
    fun findsAWebAppOnItsOwnPort() = test { instance ->
        val own = domain("a.example")
        val (host, port) = instance.endpoint.host to instance.endpoint.port
        suspend fun result(isWebAppPublic: Boolean = false) = instance.service.contact.keys.let { keys ->
            val probes = instances.internet.addresses.createProbes(
                own, port, host, port, OpenTelemetry.noop(), RequestSigner(own) { keys.current }, OwnCalls(), webAppPort = instance.site.documentPort,
            )
            SelfTest(keys, probes, Clock.System, mode = { FederationMode.OPEN }, skewDays = { emptyList() }, isWebAppPublic).run().getValue(Check.WEB_APP_PRIVATE)
        }
        val without = result()
        assertTrue(without.reason != Reason.WEB_APP_PUBLIC, "$without")
        instance.hasPublicWebApp = true
        assertEquals(CheckResult(Outcome.WARNING, Reason.WEB_APP_PUBLIC), result())
        assertEquals(without, result(isWebAppPublic = true))
    }

    @Test
    fun findsAWrongProxy() {
        val proxy = listOf(checkNotNull(Network.parse("127.0.0.1")))
        test(configure = { it.copy(trustedProxies = proxy) }) {
            assertEquals(failed(SelfTestReason.CLIENT_NOT_NAMED), it.service.selfTest().toMap()[SOURCE_ADDRESS])
        }
        test(configure = { it.copy(hasSourceLimits = false) }) {
            assertEquals(SelfTestOutcome.WARNING to SelfTestReason.SOURCE_LIMITS_OFF, it.service.selfTest().toMap()[SOURCE_ADDRESS])
        }
        test(protocol = "http/1.1") {
            val missing = notChecked(SelfTestReason.NO_HTTP2)
            val expected = good + mapOf(
                HTTP2 to failed(SelfTestReason.NO_HTTP2), SIGNED_CALL to missing, INTERNAL_PORT_CLOSED to missing, SOURCE_ADDRESS to missing,
            )
            assertEquals(expected, it.service.selfTest().toMap())
        }
    }

    @Test
    fun findsAPublicInternalInterface() = test { instance ->
        instance.site.otherPort = instance.service.server.port
        val expected = good + mapOf(
            SIGNED_CALL to failed(SelfTestReason.WRONG_SERVICE), INTERNAL_PORT_CLOSED to failed(SelfTestReason.INTERNAL_INTERFACE_PUBLIC),
            SOURCE_ADDRESS to notChecked(SelfTestReason.WRONG_SERVICE),
        )
        assertEquals(expected, instance.service.selfTest().toMap())
    }

    /** A path rule can open one service alone. */
    @Test
    fun findsEachPublicInternalService() = test { instance ->
        val servers = mapOf<String, RpcServer.() -> Unit>(
            "library" to { registerService<AccountService> { instance.service.library.accountService } },
            "catalog" to { registerService<CatalogService> { instance.service.catalog } },
        )
        for ((name, services) in servers) {
            val server = grpcServer(LOOPBACK, 0, OpenTelemetry.noop()) { services { services() } }.start()
            try {
                instance.site.otherPort = server.port
                val expected = failed(SelfTestReason.INTERNAL_INTERFACE_PUBLIC)
                assertEquals(expected, instance.service.selfTest().toMap()[INTERNAL_PORT_CLOSED], name)
            } finally {
                server.shutdownNow()
            }
        }
    }

    /** Without the address of the proxy in the configuration, one stranger can use up the limit of all callers. The report must still say why. */
    @Test
    fun findsAWrongProxyDuringManyBadRequests() = test { instance ->
        val client = grpcClient("$LOOPBACK:${instance.service.server.externalPort}", OpenTelemetry.noop())
        suspend fun badRequest(code: GrpcStatusCode) =
            assertStatus(code) { client.withService<InstanceService>().getCapabilities(GetCapabilitiesRequest {}) }
        try {
            repeat(60) { badRequest(GrpcStatusCode.UNAUTHENTICATED) }
            badRequest(GrpcStatusCode.RESOURCE_EXHAUSTED)
            assertEquals(good, instance.service.selfTest().toMap())
            // The self-test gives nobody a new place.
            badRequest(GrpcStatusCode.RESOURCE_EXHAUSTED)
        } finally {
            client.shutdownNow()
        }
    }

    /** All three calls have the address of the proxy. */
    @Test
    fun findsOneSourceOfAllInstances() = test { instance ->
        val to = Destination(domain("a.example"), listOf(instance.endpoint), instance.service.key)
        suspend fun call(name: String) {
            val key = InstanceKey.generate()
            instance.service.contact.peers.strangers.update(documentOf(name, key), Clock.System.now())
            instances.calls(RequestSigner(domain(name)) { key }).getCapabilities(to)
        }
        call("b.example")
        call("c.example")
        assertEquals(good, instance.service.selfTest().toMap())
        call("d.example")
        assertEquals(good + (SOURCE_ADDRESS to failed(SelfTestReason.SHARED_SOURCE)), instance.service.selfTest().toMap())
    }

    /** DNS never answers about a CAA record. The other results stay. */
    @OptIn(ExperimentalCoroutinesApi::class)
    @Test
    fun endsAfter23Seconds() = federationTest(domain = "a.example") {
        val app = this
        runTest {
            val probes = TestAddresses(emptySet(), emptyList()).createProbes(
                domain("a.example"), 443, domain("a.example"), 443, OpenTelemetry.noop(), RequestSigner(domain("a.example")) { app.contact.keys.current },
                OwnCalls(), beforeCaa = { awaitCancellation() },
            )
            val report = SelfTest(app.contact.keys, probes, app.clock, mode = { FederationMode.OPEN }, skewDays = { emptyList() }).run()
            assertEquals(23_000, testScheduler.currentTime)
            assertEquals(CheckResult(Outcome.NOT_CHECKED, Reason.TIMEOUT), report[Check.CAA_RECORD])
            assertEquals(CheckResult(Outcome.OK), report[Check.CLOCK])
        }
    }

    /** The server behind the proxy accepts each connection and never answers. The gateway waits 30 seconds for the report. */
    @Test
    @Tag("slow")
    fun endsInTimeWithASlowPeer() = test { instance ->
        ServerSocket(0, 50, InetAddress.getByName(LOOPBACK)).use { silent ->
            instance.site.otherPort = silent.localPort
            instances.internet.beforeCaa = { awaitCancellation() }
            val start = TimeSource.Monotonic.markNow()
            val report = withTimeout(40.seconds) { instance.service.selfTest() }.toMap()
            val time = start.elapsedNow()
            assertTrue(time in 22.seconds..25.seconds, "$time")
            val timeout = notChecked(SelfTestReason.TIMEOUT)
            val expected = good + mapOf(
                SIGNED_CALL to timeout, SOURCE_ADDRESS to timeout, CAA_RECORD to timeout,
                INTERNAL_PORT_CLOSED to notChecked(SelfTestReason.NO_CONNECTION), WEB_APP_PRIVATE to notChecked(SelfTestReason.NO_CONNECTION),
            )
            assertEquals(expected, report)
        }
    }

    @Test
    fun findsAWrongDocument() = test { instance ->
        val key = instance.service.contact.keys.current
        fun document(key: InstanceKey, host: String, port: Int) = InstanceDocument.write(
            domain("a.example"), listOf(InstanceDocument.SignedKey(key.publicKey, null)), domain(host), port, 5, key,
        )
        val endpoint = instance.endpoint
        val right = document(key, endpoint.host.toString(), endpoint.port)
        val documents = mapOf(
            // An older number with the same endpoint is fine for the other instances.
            right to OK,
            "no JSON" to failed(SelfTestReason.DOCUMENT_NOT_VALID),
            document(InstanceKey.generate(), endpoint.host.toString(), endpoint.port) to failed(SelfTestReason.OTHER_KEY),
            document(key, "c.example", 443) to failed(SelfTestReason.OTHER_ENDPOINT),
            right.replace("endpoints_signature", "nothing") to failed(SelfTestReason.ENDPOINT_NOT_SIGNED),
        )
        // One start of the self-test for each document, and 5 are allowed.
        for ((text, expected) in documents) {
            instance.otherDocument = text
            assertEquals(good + (DOCUMENT to expected), instance.service.selfTest().toMap(), text)
        }
    }

    /** Many home routers don't connect the own public address from inside, so it isn't a failure and never OK. */
    @Test
    fun checksNothingWithoutAConnection() = test { instance ->
        instance.site.close()
        val missing = notChecked(SelfTestReason.NO_CONNECTION)
        val report = instance.service.selfTest().toMap()
        for (check in listOf(DOCUMENT, CERTIFICATE, HTTP2, SIGNED_CALL, INTERNAL_PORT_CLOSED, SOURCE_ADDRESS)) {
            assertEquals(missing, report[check], "$check")
        }
        assertEquals(SelfTestOutcome.NOT_CHECKED, report[WEB_APP_PRIVATE]?.first)
    }

    /** The request has no field for a target either. */
    @Test
    fun hasOnlyTheTargetOfTheConfiguration() {
        val config = FederationConfig(GrpcServiceConfig("127.0.0.1", 0, DatabaseConfig("unused", "unused", "unused")), domain = "a.example")
        val hosts = setOf(domain("a.example"), domain("books.a.example"))
        val allowsPrivate = mutableListOf<Boolean>()
        fun create(own: String, host: String, isPrivate: Boolean = false) = PublicNetwork(
            config.copy(allowsPrivateAddresses = isPrivate), hosts, OpenTelemetry.noop(),
        ) { allowed -> EndpointResolver.forSelfTest(allowed).also { allowsPrivate += allowed } }.createProbes(
            domain(own), PublicEndpoint(domain(host), 443), RequestSigner(domain(own)) { InstanceKey.generate() }, OwnCalls(),
        )
        create("a.example", "books.a.example")
        create("a.example", "a.example", isPrivate = true)
        assertEquals(listOf(false, true), allowsPrivate)
        assertFailsWith<IllegalArgumentException> { create("b.example", "books.a.example") }
        assertFailsWith<IllegalArgumentException> { create("a.example", "b.example") }
    }

    /** The administrator checks the setup before the contact with other instances starts. */
    @Test
    fun checksTheSetupInTheModeOff() = test(configure = { it.copy(firstMode = FederationMode.OFF) }) { instance ->
        val withoutDocument = good + (DOCUMENT to notChecked(SelfTestReason.MODE_OFF))
        assertEquals(withoutDocument, instance.service.selfTest().toMap())
        // A static web server has the document in each mode.
        val document = instance.service.contact.keys.publicDocument()
        instance.otherDocument = document
        assertEquals(good, instance.service.selfTest().toMap())
        instance.otherDocument = "no JSON"
        assertEquals(good + (DOCUMENT to failed(SelfTestReason.DOCUMENT_NOT_VALID)), instance.service.selfTest().toMap())
        // The self-test opens nothing for others.
        instance.otherDocument = null
        assertStatus(GrpcStatusCode.NOT_FOUND) { instance.service.settings.getInstanceDocument(GetInstanceDocumentRequest {}) }
        instance.service.settings.setFederationMode(SetFederationModeRequest { mode = ProtoFederationMode.OPEN })
        assertEquals(good, instance.service.selfTest().toMap())
    }

    /** The default after the administrator set the domain. */
    @Test
    fun anInstanceWithOnlyADomainAnswersNobody() = test(
        configure = { it.copy(firstMode = FederationConfig(it.grpc).firstMode) },
    ) { instance ->
        val service = instance.service
        val key = InstanceKey.generate()
        val to = Destination(domain("a.example"), listOf(instance.endpoint), service.key)
        suspend fun call(): CallFailure = assertFailsWith<CallFailure> { instances.calls(RequestSigner(domain("b.example")) { key }).getCapabilities(to) }
        // Without a known key, the general answer. The service doesn't load the document of the caller.
        val unknown = call()
        assertEquals(Triple(false, GrpcStatusCode.UNAUTHENTICATED, null), Triple(unknown.isSigned, unknown.code, unknown.reason))
        // With a valid signature, the answer says only that there is no contact.
        service.contact.peers.strangers.update(documentOf("b.example", key), Clock.System.now())
        val known = call()
        assertEquals(Triple(true, GrpcStatusCode.PERMISSION_DENIED, FederationReason.INSTANCE_NOT_ALLOWED), Triple(known.isSigned, known.code, known.reason))
        assertStatus(GrpcStatusCode.NOT_FOUND) { service.settings.getInstanceDocument(GetInstanceDocumentRequest {}) }
        assertFalse(service.person("ann").view().otherInstancesAllowed)
        // The self-test runs and changes nothing of this.
        assertEquals(OK, service.selfTest().toMap()[SIGNED_CALL])
        assertEquals(GrpcStatusCode.PERMISSION_DENIED, call().code)
    }

    /** Without an address, no check of the network runs, and nothing is OK that nobody checked. */
    @Test
    fun checksNothingWithoutAnAddress() = federationTest(domain = "a.example") {
        val report = selfTest().toMap()
        assertEquals(failed(SelfTestReason.NO_ADDRESS), report[DNS])
        for (check in listOf(DOCUMENT, CERTIFICATE, HTTP2, SIGNED_CALL, INTERNAL_PORT_CLOSED, SOURCE_ADDRESS, WEB_APP_PRIVATE)) {
            assertEquals(notChecked(SelfTestReason.DNS_NOT_OK), report[check], "$check")
        }
    }

    @Test
    fun findsAWrongClock() = TwoInstances().use { both ->
        runBlocking {
            both.befriend()
            assertEquals(OK, both.a.selfTest().toMap()[CLOCK])
            fun error(day: String) = both.a.execute("UPDATE peer SET last_error = 'CLOCK_SKEW', last_error_since = $day, last_error_day = $day WHERE domain = 'b.example'")
            val today = "DATE '${both.clock.now().toString().take(10)}'"
            error("$today - 1")
            assertEquals(failed(SelfTestReason.CLOCK_SKEW), both.a.selfTest().toMap()[CLOCK])
            error("$today - 2")
            assertEquals(OK, both.a.selfTest().toMap()[CLOCK])
        }
    }

    @Test
    fun runsOneAtATimeAndFiveInTenMinutes() = federationTest(domain = "a.example") {
        repeat(5) { selfTest() }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { selfTest() }
        clock.advance(9.minutes)
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { selfTest() }
        clock.advance(1.minutes)
        selfTest()
    }

    @Test
    fun rejectsASecondOneAtTheSameTime() = test { instance ->
        val answers = List(4) { async { runCatching { instance.service.selfTest() } } }.awaitAll()
        assertEquals(1, answers.count { it.isSuccess })
    }

    @Test
    fun showsTheEndpointInTheSettings() = test { instance ->
        val settings = instance.service.settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings
        assertEquals("${instance.endpoint.host}:${instance.endpoint.port}", settings.endpoint)
        assertTrue(settings.endpointsVersion > 0 && "\"endpoints_version\":${settings.endpointsVersion}" in settings.key.document)
    }
}
