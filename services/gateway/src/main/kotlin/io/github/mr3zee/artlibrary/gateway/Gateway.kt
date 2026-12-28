package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.common.withoutPropagation
import io.github.mr3zee.artlibrary.gateway.admin.accountAdminRoutes
import io.github.mr3zee.artlibrary.gateway.admin.federationAdminRoutes
import io.github.mr3zee.artlibrary.gateway.admin.inviteAdminRoutes
import io.github.mr3zee.artlibrary.gateway.admin.registrationAdminRoutes
import io.github.mr3zee.artlibrary.gateway.auth.SessionCookie
import io.github.mr3zee.artlibrary.gateway.auth.authRoutes
import io.github.mr3zee.artlibrary.gateway.auth.withSession
import io.github.mr3zee.artlibrary.gateway.books.booksRoutes
import io.github.mr3zee.artlibrary.gateway.covers.coverRoutes
import io.github.mr3zee.artlibrary.gateway.export.ExportLimits
import io.github.mr3zee.artlibrary.gateway.export.exportRoutes
import io.github.mr3zee.artlibrary.gateway.friends.friendsRoutes
import io.github.mr3zee.artlibrary.gateway.friends.instanceDocumentRoute
import io.github.mr3zee.artlibrary.gateway.friends.sharingRoutes
import io.github.mr3zee.artlibrary.gateway.friends.visitRoutes
import io.github.mr3zee.artlibrary.gateway.library.libraryRoutes
import io.github.mr3zee.artlibrary.gateway.records.recordsRoutes
import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.engine.EmbeddedServer
import io.ktor.server.engine.connector
import io.ktor.server.engine.embeddedServer
import io.ktor.server.netty.Netty
import io.ktor.server.plugins.bodylimit.RequestBodyLimit
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import io.netty.channel.ChannelHandlerContext
import io.netty.handler.timeout.IdleStateEvent
import io.netty.handler.timeout.IdleStateHandler
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.instrumentation.ktor.v3_0.KtorServerTelemetry
import kotlinx.coroutines.runBlocking
import org.slf4j.LoggerFactory
import java.net.BindException
import java.util.concurrent.TimeUnit.MILLISECONDS
import kotlin.time.Duration
import kotlin.time.TimeSource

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

        /**
         * @param time for the pause between two exports. A test replaces it.
         * @throws StartupException when the port is in use
         */
        fun start(config: GatewayConfig, telemetry: OpenTelemetry, time: TimeSource = TimeSource.Monotonic): Gateway =
            start(config, telemetry, TimeLimits(), ExportLimits(time = time))

        internal fun start(config: GatewayConfig, telemetry: OpenTelemetry, limits: TimeLimits, exports: ExportLimits = ExportLimits()): Gateway {
            val connections = BackendConnections(config, telemetry)
            try {
                val server = embeddedServer(
                    Netty,
                    configure = {
                        connector {
                            host = config.host
                            port = config.port
                        }
                        channelPipelineConfig = {
                            addFirst(SilentConnections(limits.silence))
                            addLast(BodyWatcher())
                        }
                    },
                ) {
                    gatewayModule(connections.backends, config, telemetry, limits, exports = exports)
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

/** @param config the addresses and the port have no effect */
internal fun Application.gatewayModule(
    backends: Backends,
    config: GatewayConfig,
    telemetry: OpenTelemetry,
    limits: TimeLimits = TimeLimits(),
    // Two limits, because a slow friend must not block the own library.
    libraryAnswers: AnswerLimits = AnswerLimits(),
    visitAnswers: AnswerLimits = AnswerLimits(),
    publicRequests: PublicRequestLimits = PublicRequestLimits(),
    recordRequests: AccountRequestLimits = recordLimits(config),
    coverUploads: AccountRequestLimits = AccountRequestLimits(),
    exports: ExportLimits = ExportLimits(),
) {
    val cookie = SessionCookie(secure = config.publicUrl.startsWith("https://", ignoreCase = true))
    timeLimits = limits
    limitRequestTime(limits)
    // The first plugin, so that the logs of the other plugins have the trace ID.
    install(KtorServerTelemetry) { setOpenTelemetry(telemetry.withoutPropagation()) }
    install(requestSources(config.trustedProxies, publicRequests))
    install(SecurityHeaders)
    installApiErrors(cookie)
    install(CrossSiteProtection)
    installCompression()
    protectBodiesInParts()
    routing {
        route("/api/v1") {
            install(RequestBodyLimit) { bodyLimit { MAX_JSON_BYTES } }
            healthRoutes(backends)
            authRoutes(backends.accounts, cookie)
            withSession(backends.accounts, cookie) {
                libraryRoutes(backends.library, backends.catalog, backends.records, libraryAnswers)
                booksRoutes(backends.catalog, recordRequests)
                recordsRoutes(backends.records, backends.accounts, recordRequests)
                coverRoutes(backends.catalog, coverUploads)
                sharingRoutes(backends.sharing)
                exportRoutes(backends, exports, libraryAnswers)
                friendsRoutes(backends.friends, config.publicUrl)
                visitRoutes(backends.visits, backends.catalog, visitAnswers)
                federationAdminRoutes(backends.instanceSettings, backends.accounts)
                accountAdminRoutes(backends.accountAdministration, config.publicUrl)
                inviteAdminRoutes(backends.accountAdministration)
                registrationAdminRoutes(backends.accountAdministration, backends.accounts)
            }
        }
        instanceDocumentRoute(backends.instanceSettings, backends.accounts)
        config.webDir?.let(::webApp)
    }
}

/**
 * Closes a connection without traffic in both directions.
 *
 * `requestReadTimeoutSeconds` of Ktor isn't enough: it keeps a connection that has no complete request, and it stops
 * a slow download, because the client sends nothing during a download.
 */
internal class SilentConnections(limit: Duration) : IdleStateHandler(0, 0, limit.inWholeMilliseconds, MILLISECONDS) {
    override fun channelIdle(context: ChannelHandlerContext, event: IdleStateEvent) {
        context.close()
    }
}
