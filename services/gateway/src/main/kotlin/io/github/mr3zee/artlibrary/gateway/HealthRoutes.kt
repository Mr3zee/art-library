package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.HealthResponse
import io.github.mr3zee.artlibrary.common.READINESS
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse.ServingStatus
import io.grpc.health.v1.invoke
import io.ktor.http.HttpStatusCode
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.rpc.grpc.GrpcStatusException
import kotlin.time.Duration.Companion.seconds
import org.slf4j.LoggerFactory

private val log = LoggerFactory.getLogger("io.github.mr3zee.artlibrary.gateway.Health")

internal fun Route.healthRoutes(backends: Backends) {
    // The gateway process runs.
    get("/health") { call.respond(HealthResponse(status = "ok")) }

    // The gateway and all services behind it can do their work.
    get("/ready") {
        val unavailable = coroutineScope {
            backends.health
                .map { (name, health) -> async { name.takeUnless { health.isReady() } } }
                .awaitAll()
                .filterNotNull()
        }
        if (unavailable.isNotEmpty()) {
            val message = "These services aren't ready: ${unavailable.joinToString()}."
            // An ApiException logs its stack trace, and an orchestrator calls this route every few seconds.
            log.warn("These services aren't ready: {}.", unavailable.joinToString())
            call.respond(HttpStatusCode.ServiceUnavailable, ApiError(ApiErrorCode.SERVICE_UNAVAILABLE, message))
            return@get
        }
        call.respond(HealthResponse(status = "ready"))
    }
}

private suspend fun Health.isReady(): Boolean = try {
    withTimeoutOrNull(2.seconds) { check(HealthCheckRequest { service = READINESS }).status } == ServingStatus.SERVING
} catch (_: GrpcStatusException) {
    false
}
