package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.gateway.auth.SessionCookie
import io.github.mr3zee.artlibrary.gateway.auth.authRoutes
import io.github.mr3zee.artlibrary.gateway.auth.withSession
import io.github.mr3zee.artlibrary.gateway.books.booksRoutes
import io.github.mr3zee.artlibrary.gateway.covers.coverRoutes
import io.github.mr3zee.artlibrary.gateway.library.libraryRoutes
import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.engine.EmbeddedServer
import io.ktor.server.engine.embeddedServer
import io.ktor.server.netty.Netty
import io.ktor.server.plugins.bodylimit.RequestBodyLimit
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.instrumentation.ktor.v3_0.KtorServerTelemetry
import kotlinx.coroutines.runBlocking
import org.slf4j.LoggerFactory
import java.net.BindException

class Gateway private constructor(
    private val server: EmbeddedServer<*, *>,
    private val connections: AutoCloseable,
) : AutoCloseable {
    val port: Int get() = runBlocking { server.engine.resolvedConnectors().first().port }

    override fun close() {
        closeAll(listOf(connections, AutoCloseable { server.stop(gracePeriodMillis = 500, timeoutMillis = 5_000) }))
    }

    companion object {
        private val log = LoggerFactory.getLogger(Gateway::class.java)

        /** @throws StartupException when the port is in use */
        fun start(config: GatewayConfig, telemetry: OpenTelemetry): Gateway {
            val connections = BackendConnections(config, telemetry)
            try {
                val server = embeddedServer(Netty, port = config.port, host = config.host) {
                    gatewayModule(connections.backends, config, telemetry)
                }
                server.start(wait = false)
                return Gateway(server, connections).also {
                    log.info("The gateway listens for HTTP on {}:{}", config.host, it.port)
                }
            } catch (e: Throwable) {
                connections.close()
                if (e !is BindException) throw e
                throw StartupException("Can't listen on ${config.host}:${config.port}: ${e.message}", e)
            }
        }
    }
}

/** @param config only [GatewayConfig.publicUrl] and [GatewayConfig.webDir] have an effect */
internal fun Application.gatewayModule(backends: Backends, config: GatewayConfig, telemetry: OpenTelemetry) {
    val cookie = SessionCookie(secure = config.publicUrl.startsWith("https://", ignoreCase = true))
    // The first plugin, so that the logs of the other plugins have the trace ID.
    install(KtorServerTelemetry) { setOpenTelemetry(telemetry) }
    install(SecurityHeaders)
    installApiErrors(cookie)
    install(CrossSiteProtection)
    routing {
        route("/api/v1") {
            install(RequestBodyLimit) { bodyLimit { MAX_JSON_BYTES } }
            healthRoutes(backends)
            authRoutes(backends.accounts, cookie)
            withSession(backends.accounts, cookie) {
                libraryRoutes(backends.library, backends.catalog)
                booksRoutes(backends.catalog)
                coverRoutes(backends.catalog)
            }
        }
        config.webDir?.let(::webApp)
    }
}
