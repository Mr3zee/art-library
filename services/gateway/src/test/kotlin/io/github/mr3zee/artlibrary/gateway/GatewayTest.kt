package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.ktor.client.request.get
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import io.ktor.server.testing.testApplication
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals

class GatewayTest {
    private class FakeCatalog(private val result: (String) -> Edition) : CatalogService {
        override suspend fun lookupByIsbn(message: LookupByIsbnRequest) =
            LookupByIsbnResponse { edition = result(message.isbn) }
    }

    private val echoCatalog = FakeCatalog {
        Edition {
            title = "T"
            authors = listOf("A")
            isbn13 = it
        }
    }

    private fun failingCatalog(code: GrpcStatusCode) = FakeCatalog { throw code.asException() }

    private fun get(path: String, catalog: CatalogService = echoCatalog, check: suspend (HttpResponse) -> Unit) =
        testApplication {
            application { gatewayModule(catalog) }
            check(client.get(path))
        }

    private fun assertError(
        path: String,
        status: HttpStatusCode,
        code: ApiErrorCode,
        catalog: CatalogService = echoCatalog,
    ) = get(path, catalog) {
        assertEquals(status, it.status)
        assertEquals(code, Json.decodeFromString<ApiError>(it.bodyAsText()).code)
    }

    @Test
    fun reportsHealth() = get("/api/v1/health") {
        assertEquals(HttpStatusCode.OK, it.status)
        assertEquals("""{"status":"ok"}""", it.bodyAsText())
    }

    @Test
    fun sendsNormalizedIsbnToCatalog() = get("/api/v1/books/lookup?isbn=0-14-032872-6") {
        assertEquals(HttpStatusCode.OK, it.status)
        assertEquals("""{"edition":{"title":"T","authors":["A"],"isbn13":"9780140328721"}}""", it.bodyAsText())
    }

    @Test
    fun rejectsInvalidIsbn() {
        assertError("/api/v1/books/lookup?isbn=123", HttpStatusCode.BadRequest, ApiErrorCode.INVALID_ISBN)
        assertError("/api/v1/books/lookup", HttpStatusCode.BadRequest, ApiErrorCode.INVALID_ISBN)
    }

    @Test
    fun mapsCatalogErrors() {
        val path = "/api/v1/books/lookup?isbn=9780140328721"
        assertError(
            path, HttpStatusCode.NotFound, ApiErrorCode.EDITION_NOT_FOUND,
            failingCatalog(GrpcStatusCode.NOT_FOUND),
        )
        assertError(
            path, HttpStatusCode.ServiceUnavailable, ApiErrorCode.CATALOG_UNAVAILABLE,
            failingCatalog(GrpcStatusCode.UNAVAILABLE),
        )
        assertError(
            path, HttpStatusCode.InternalServerError, ApiErrorCode.INTERNAL,
            failingCatalog(GrpcStatusCode.INTERNAL),
        )
    }

    @Test
    fun returnsJsonForUnknownPath() =
        assertError("/api/v1/nothing", HttpStatusCode.NotFound, ApiErrorCode.NOT_FOUND)
}
