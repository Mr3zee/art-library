package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnResponse
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.PingRequest
import io.github.mr3zee.artlibrary.library.v1.PingResponse
import io.grpc.health.v1.Health
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import io.ktor.server.routing.Route
import io.ktor.server.routing.routing
import io.ktor.server.testing.ApplicationTestBuilder
import io.ktor.server.testing.testApplication
import io.opentelemetry.api.OpenTelemetry
import kotlinx.serialization.json.Json
import kotlin.test.assertEquals

internal object UnusedCatalog : CatalogService {
    override suspend fun lookupByIsbn(message: LookupByIsbnRequest): LookupByIsbnResponse = error("Not expected")
}

internal object UnusedLibrary : LibraryService {
    override suspend fun ping(message: PingRequest): PingResponse = error("Not expected")
}

/** Runs the gateway with fake backends. [extraRoutes] adds routes that exist only in the test. */
internal fun testGateway(
    catalog: CatalogService = UnusedCatalog,
    library: LibraryService = UnusedLibrary,
    health: Map<String, Health> = emptyMap(),
    extraRoutes: Route.() -> Unit = {},
    test: suspend ApplicationTestBuilder.() -> Unit,
) = testApplication {
    application {
        gatewayModule(Backends(catalog, library, health), OpenTelemetry.noop())
        routing { extraRoutes() }
    }
    test()
}

internal suspend fun HttpResponse.assertError(status: HttpStatusCode, code: ApiErrorCode, message: String? = null) {
    assertEquals(status, this.status)
    val error = Json.decodeFromString<ApiError>(bodyAsText())
    assertEquals(code, error.code)
    if (message != null) assertEquals(message, error.message)
}
