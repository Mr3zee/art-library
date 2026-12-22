package io.github.mr3zee.artlibrary.gateway.books

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import kotlin.test.Test
import kotlin.test.assertEquals

class BooksRoutesTest {
    private class FakeCatalog(private val result: (String) -> Edition) : CatalogService by unused() {
        override suspend fun lookupByIsbn(message: LookupByIsbnRequest) =
            LookupByIsbnResponse { edition = result(message.isbn) }
    }

    @Test
    fun sendsNormalizedIsbnToCatalog() {
        val catalog = FakeCatalog {
            Edition {
                title = "T"
                authors = listOf("A")
                isbn13 = it
            }
        }
        testGateway(catalog) {
            val response = client.get("/api/v1/books/lookup?isbn=0-14-032872-6")
            assertEquals(HttpStatusCode.OK, response.status)
            assertEquals(
                """{"edition":{"title":"T","authors":["A"],"isbn13":"9780140328721"}}""",
                response.bodyAsText(),
            )
        }
    }

    @Test
    fun rejectsInvalidIsbn() = testGateway {
        for (query in listOf("?isbn=123", "")) {
            client.get("/api/v1/books/lookup$query").assertError(HttpStatusCode.BadRequest, ApiErrorCode.INVALID_ISBN)
        }
    }

    @Test
    fun reportsUnknownEdition() =
        testGateway(FakeCatalog { throw GrpcStatusCode.NOT_FOUND.asException("No edition.") }) {
            client.get("/api/v1/books/lookup?isbn=9780140328721")
                .assertError(HttpStatusCode.NotFound, ApiErrorCode.EDITION_NOT_FOUND, "No edition.")
        }
}
