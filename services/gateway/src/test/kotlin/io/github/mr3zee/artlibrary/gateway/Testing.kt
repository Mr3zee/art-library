package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.library.v1.LibraryService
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
import java.lang.reflect.Proxy
import kotlin.test.assertEquals

/**
 * Implements the interface [T]. Every call fails.
 *
 * A fake overrides only the functions that its test needs: `class FakeCatalog : CatalogService by unused()`.
 * Then a new RPC in the `.proto` file doesn't break the fake.
 */
internal inline fun <reified T : Any> unused(): T = unused(T::class.java)

internal fun <T : Any> unused(type: Class<T>): T = type.cast(
    Proxy.newProxyInstance(type.classLoader, arrayOf(type)) { _, method, _ ->
        error("The test doesn't expect a call of ${type.simpleName}.${method.name}")
    },
)

/** Runs the gateway with fake backends. [extraRoutes] adds routes that exist only in the test. */
internal fun testGateway(
    catalog: CatalogService = unused(),
    library: LibraryService = unused(),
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
