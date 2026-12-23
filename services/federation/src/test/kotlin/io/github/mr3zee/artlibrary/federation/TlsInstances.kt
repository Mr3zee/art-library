package io.github.mr3zee.artlibrary.federation

import com.sun.net.httpserver.HttpServer
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.federation.RequestSigner
import io.github.mr3zee.artlibrary.federation.remote.InstanceConnections
import io.github.mr3zee.artlibrary.friends.v1.Friends
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import java.net.InetSocketAddress
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode

/** Two real services with TLS, signatures, the document of each domain, and the jobs of the service. Only the addresses are special. */
internal class TlsInstances(domains: List<String> = listOf("a.example", "b.example")) {
    val internet = TestInternet(domains)

    /** The gateway of the instance has the document, and port 8484 is behind a reverse proxy. */
    inner class Instance(
        val domain: String,
        telemetry: OpenTelemetry = OpenTelemetry.noop(),
        protocol: String = "h2",
        library: FakeLibrary = FakeLibrary(),
        configure: (FederationConfig) -> FederationConfig = { it },
    ) : AutoCloseable {
        private val app: TestFederation

        /** In place of the document. */
        @Volatile
        var otherDocument: String? = null

        /** The API of the web app is on the public address too. */
        @Volatile
        var hasPublicWebApp = false
        private val web = HttpServer.create(InetSocketAddress(LOOPBACK, 0), 0).apply {
            createContext("/api/v1/instance") { exchange ->
                val text = "{\"registrationMode\":\"INVITE\",\"hasAccounts\":true}".encodeToByteArray()
                exchange.sendResponseHeaders(if (hasPublicWebApp) 200 else 404, if (hasPublicWebApp) text.size.toLong() else -1)
                exchange.responseBody.use { if (hasPublicWebApp) it.write(text) }
            }
            createContext("/.well-known/art-library") { exchange ->
                val text = otherDocument ?: try {
                    runBlocking { app.settings.getInstanceDocument(GetInstanceDocumentRequest {}).document }
                } catch (e: GrpcStatusException) {
                    if (e.status.statusCode == GrpcStatusCode.NOT_FOUND) null else throw e
                }
                exchange.sendResponseHeaders(if (text == null) 404 else 200, text?.length?.toLong() ?: -1)
                exchange.responseBody.use { out -> text?.let { out.write(it.encodeToByteArray()) } }
            }
            start()
        }
        val site = internet.Site(domain, { web.address.port }, { checkNotNull(app.server.externalPort) }, protocol)
        val endpoint get() = site.endpoint
        val service get() = app

        init {
            app = TestFederation(domain, clock = null, telemetry = telemetry, realNetwork = internet.network(telemetry), hasJobs = true, library = library) {
                configure(it.copy(publicEndpoint = site.endpoint))
            }
        }

        override fun close() {
            app.close()
            site.close()
            web.stop(0)
        }
    }

    fun calls(signer: RequestSigner) = internet.calls(signer, OpenTelemetry.noop(), InstanceConnections())
}

/** The services use the real time. */
internal suspend fun Person.waitFor(isDone: (Friends) -> Boolean) = withTimeout(40.seconds) {
    while (!isDone(view())) delay(100.milliseconds)
}
