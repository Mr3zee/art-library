package io.github.mr3zee.artlibrary.gateway.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentRequest
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentResponse
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettingsService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.testConfig
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoResponse
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import org.junit.jupiter.api.io.TempDir
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals

class InstanceDocumentTest {
    private class FakeInstance(private val answer: () -> String) : InstanceSettingsService by unused() {
        override suspend fun getInstanceDocument(message: GetInstanceDocumentRequest) =
            GetInstanceDocumentResponse { document = answer() }
    }

    private class FakeAccounts(private val exist: Boolean) : AccountService by unused() {
        override suspend fun getInstanceInfo(message: GetInstanceInfoRequest) = GetInstanceInfoResponse { hasAccounts = exist }
    }

    private val path = "/.well-known/art-library"
    private val json = """{ "version": 1, "domain": "b.example" }"""

    @Test
    fun returnsTheDocumentWithoutAChange(@TempDir dir: File) {
        dir.resolve("index.html").writeText("page")
        for (config in listOf(testConfig, testConfig.copy(webDir = dir))) {
            testGateway(instanceSettings = FakeInstance { json }, accounts = FakeAccounts(true), config = config) {
                val response = client.get(path)
                assertEquals(HttpStatusCode.OK, response.status)
                assertEquals(json, response.bodyAsText())
                assertEquals(ContentType.Application.Json, response.contentType()?.withoutParameters())
                assertEquals("no-store", response.headers[HttpHeaders.CacheControl])
                assertEquals("default-src 'none'; frame-ancestors 'none'", response.headers["Content-Security-Policy"])
            }
        }
    }

    @Test
    fun hidesTheReasonWhenThereIsNoDocument() {
        val answers = mutableListOf<String>()
        testGateway(instanceSettings = FakeInstance { json }, accounts = FakeAccounts(false)) {
            client.get(path).also { answers += it.bodyAsText() }.assertError(HttpStatusCode.NotFound, ApiErrorCode.NOT_FOUND)
        }
        testGateway(instanceSettings = FakeInstance { throw GrpcStatusCode.NOT_FOUND.asException("No domain.") }, accounts = unused()) {
            client.get(path).also { answers += it.bodyAsText() }.assertError(HttpStatusCode.NotFound, ApiErrorCode.NOT_FOUND)
        }
        assertEquals(1, answers.distinct().size)
    }

    @Test
    fun reportsAnOutage() =
        testGateway(instanceSettings = FakeInstance { throw GrpcStatusCode.UNAVAILABLE.asException() }, accounts = unused()) {
            client.get(path).assertError(HttpStatusCode.ServiceUnavailable, ApiErrorCode.SERVICE_UNAVAILABLE)
        }
}
