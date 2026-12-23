package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.federation.EndpointResolver
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.Network
import io.github.mr3zee.artlibrary.common.federation.OwnCalls
import io.github.mr3zee.artlibrary.common.federation.RequestSigner
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.github.mr3zee.artlibrary.federation.remote.PublicNetwork
import io.github.mr3zee.artlibrary.friends.v1.FederationMode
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
import io.opentelemetry.api.OpenTelemetry
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.minutes
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode

private typealias Report = Map<SelfTestCheck, Pair<SelfTestOutcome, SelfTestReason?>>

private val OK = SelfTestOutcome.OK to null
private fun failed(reason: SelfTestReason) = SelfTestOutcome.FAILED to reason
private fun notChecked(reason: SelfTestReason) = SelfTestOutcome.NOT_CHECKED to reason

/** The self-test through a reverse proxy with TLS. `OwnEndpointProbesTest` has the cases of one connection. */
class SelfTestTest {
    private val internet = TlsInstances(listOf("a.example"))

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
    ) = internet.Instance("a.example", protocol = protocol, configure = configure).use { runBlocking { block(it) } }

    @Test
    fun checksACorrectInstance() = test { instance ->
        val report = instance.service.selfTest()
        assertEquals(good, report.toMap())
        assertEquals("curl --fail https://a.example/.well-known/art-library", report.outsideCommand)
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

    @Test
    fun hasNoDocumentInTheModeOff() = test { instance ->
        instance.service.settings.setFederationMode(SetFederationModeRequest { mode = FederationMode.OFF })
        assertEquals(good + (DOCUMENT to notChecked(SelfTestReason.MODE_OFF)), instance.service.selfTest().toMap())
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
            fun error(day: String) = both.a.execute("UPDATE peer SET last_error = 'CLOCK_SKEW', last_error_day = $day WHERE domain = 'b.example'")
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
