package io.github.mr3zee.artlibrary.federation

import com.sun.net.httpserver.HttpServer
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.FederationClients
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.RequestSigner
import io.github.mr3zee.artlibrary.common.federation.TestAddresses
import io.github.mr3zee.artlibrary.common.federation.TestTlsCertificate
import io.github.mr3zee.artlibrary.common.federation.TestTlsProxy
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.github.mr3zee.artlibrary.federation.remote.CallFailure
import io.github.mr3zee.artlibrary.federation.remote.Destination
import io.github.mr3zee.artlibrary.federation.remote.InstanceNetwork
import io.github.mr3zee.artlibrary.federation.remote.SignedInstanceCalls
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition
import io.github.mr3zee.artlibrary.friends.v1.Friends
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentRequest
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.grpc.GrpcStatusCode
import java.net.InetSocketAddress
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

/** Two real services with TLS, signatures, the document of each domain, and the jobs of the service. Only the addresses are special. */
class TlsTest {
    private val domains = listOf("a.example", "b.example")
    private val certificates = domains.associateWith { TestTlsCertificate(it, "books.$it") }
    private val addresses =
        TestAddresses(domains.flatMap { listOf(it, "books.$it") }.toSet(), certificates.values.map { it.certificate })
    private val instances = mutableMapOf<String, Instance>()

    /** The gateway of the instance has the document, and port 8484 is behind a reverse proxy. */
    private inner class Instance(val domain: String) : AutoCloseable {
        private val app: TestFederation
        private val web = HttpServer.create(InetSocketAddress(LOOPBACK, 0), 0).apply {
            createContext("/.well-known/art-library") { exchange ->
                val text = runBlocking { app.settings.getInstanceDocument(GetInstanceDocumentRequest {}).document }
                exchange.sendResponseHeaders(200, text.length.toLong())
                exchange.responseBody.use { it.write(text.encodeToByteArray()) }
            }
            start()
        }
        private val documents = TestTlsProxy(certificates.getValue(domain), "http/1.1") { web.address.port }
        private val calls = TestTlsProxy(certificates.getValue(domain), "h2") { checkNotNull(app.server.externalPort) }
        val documentPort get() = documents.port
        val endpoint = PublicEndpoint(domain("books.$domain"), calls.port)
        val service get() = app

        init {
            app = TestFederation(domain, clock = null, realNetwork = Network(), hasJobs = true) { it.copy(publicEndpoint = endpoint) }
            instances[domain] = this
        }

        override fun close() {
            app.close()
            calls.close()
            documents.close()
            web.stop(0)
        }
    }

    private inner class Network : InstanceNetwork {
        private val loader = addresses.createLoader { instances.getValue(it.toString()).documentPort }
        override fun createLoader() = loader
        override suspend fun loadOwnDocument(domain: FederationDomain): DocumentLoad = loader.load(domain)
        override fun createCalls(signer: RequestSigner) = calls(signer)
        override suspend fun refreshOwnAddresses() = true
    }

    private fun calls(signer: RequestSigner) = SignedInstanceCalls(
        signer, addresses.resolver, FederationClients(OpenTelemetry.noop(), certificates.values.map { it.certificate }),
    )

    private suspend fun Person.waitFor(isDone: (Friends) -> Boolean) = withTimeout(40.seconds) {
        while (!isDone(view())) delay(100.milliseconds)
    }

    @Test
    fun becomesFriendsOverTheNetwork() = Instance("a.example").use { a ->
        Instance("b.example").use { b ->
            runBlocking {
                val ann = a.service.person("ann")
                val kim = b.service.person("kim")
                val ticket = kim.createInvite().ticket
                ann.send("kim@b.example", ticket.code, ticket.keyId)
                for (person in listOf(ann, kim)) person.waitFor { it.friends.singleOrNull()?.condition == FriendCondition.OPEN }

                // A new key of one side needs no action of a user.
                val old = b.service.key
                b.service.settings.startKeyRotation(StartKeyRotationRequest {})
                assertTrue(b.service.key != old)
                kim.removeFriend("ann")
                ann.waitFor { it.friends.isEmpty() }

                rejectsStrangers(a, b)
            }
        }
    }

    private suspend fun rejectsStrangers(a: Instance, b: Instance) {
        // A stranger signs in the name of a known instance.
        val forged = InstanceKey.generate()
        val to = Destination(domain("a.example"), listOf(a.endpoint), a.service.key)
        val failure = assertFailsWith<CallFailure> { calls(RequestSigner(domain("b.example")) { forged }).getCapabilities(to) }
        assertEquals(Triple(false, GrpcStatusCode.UNAUTHENTICATED, null), Triple(failure.isSigned, failure.code, failure.reason))

        // The answer has another key than the expected one.
        val real = calls(RequestSigner(domain("b.example")) { b.service.contact.keys.current })
        val wrong = Destination(to.domain, to.endpoints, forged.publicKey)
        val unproven = assertFailsWith<CallFailure> { real.getCapabilities(wrong) }
        assertTrue(!unproven.isSigned && unproven.hasUnknownKey)
        assertEquals(listOf("friend-invites"), real.getCapabilities(to).features)

        // The name has no address, or the address is the own one.
        val nowhere = Destination(to.domain, listOf(PublicEndpoint(domain("c.example"), 443)), to.key)
        assertEquals(GrpcStatusCode.UNAVAILABLE, assertFailsWith<CallFailure> { real.getCapabilities(nowhere) }.code)
    }
}
