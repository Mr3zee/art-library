package io.github.mr3zee.artlibrary.gateway.export

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.json
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.sync.v1.ImportService
import io.github.mr3zee.artlibrary.sync.v1.ListRunsRequest
import io.ktor.client.HttpClient
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsBytes
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import java.util.zip.ZipInputStream
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

class ExportRoutesTest {
    private val asked = mutableListOf<String>()
    private val fakes = ExportFakes(asked)

    private suspend fun HttpClient.export(body: String = """{"privateNotes":true}""") = post("/api/v1/library/export") {
        signedIn()
        json(body)
    }

    private suspend fun HttpResponse.unzip(): Map<String, ByteArray> = ZipInputStream(bodyAsBytes().inputStream()).use { zip ->
        generateSequence { zip.nextEntry }.associate { it.name to zip.readBytes() }
    }

    @Test
    fun sendsAFileThatTheBrowserStores() = testGateway(fakes.Catalog(), fakes.Library(), sharing = fakes.Sharing(), imports = fakes.Imports()) {
        val response = client.export()
        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals("application/zip", response.headers[HttpHeaders.ContentType])
        assertEquals("no-store", response.headers[HttpHeaders.CacheControl])
        assertEquals("nosniff", response.headers["X-Content-Type-Options"])
        val disposition = response.headers[HttpHeaders.ContentDisposition].orEmpty()
        assertTrue(Regex("attachment; filename=\"?art-library-\\d{4}-\\d\\d-\\d\\d\\.zip\"?").matches(disposition), disposition)
        val files = response.unzip()
        assertContentEquals("abcdef".encodeToByteArray(), files["covers/$pictureKey.jpg"])
        assertTrue("$CANARY shelf" in files.getValue("rooms/books.json").decodeToString())
        // The build puts the version in place of the variable.
        assertTrue(Regex("\"software\":\"\\d+\\.\\d+\\.\\d+[^\"]*\"").containsMatchIn(files.getValue("manifest.json").decodeToString()))
        assertEquals("manifest.json", files.keys.last())
    }

    /** The request can't name an account. */
    @Test
    fun asksOnlyForTheAccountOfTheSession() = testGateway(fakes.Catalog(), fakes.Library(), sharing = fakes.Sharing(), imports = fakes.Imports()) {
        client.export("""{"privateNotes":true,"accountId":"account-2"}""").bodyAsBytes()
        assertTrue(asked.all { it == ACCOUNT_ID }, "$asked")
        assertTrue(asked.size in setOf(0, 6), "$asked")
        client.post("/api/v1/library/export?accountId=account-2") {
            signedIn()
            header("X-Account-Id", "account-2")
            json("""{"privateNotes":true}""")
        }.bodyAsBytes()
        assertEquals(List(6) { ACCOUNT_ID }, asked.takeLast(6))
    }

    @Test
    fun asksNothingWithoutASession() = testGateway(fakes.Catalog(), fakes.Library(), sharing = fakes.Sharing(), imports = fakes.Imports()) {
        client.post("/api/v1/library/export") { json("""{"privateNotes":true}""") }.assertError(HttpStatusCode.Unauthorized, ApiErrorCode.UNAUTHENTICATED)
        assertEquals(emptyList(), asked)
    }

    @Test
    fun needsTheChoiceAboutPrivateNotes() = testGateway(fakes.Catalog(), fakes.Library(), sharing = fakes.Sharing(), imports = fakes.Imports()) {
        client.export("{}").assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        // A wrong request doesn't use up the minute.
        assertEquals(HttpStatusCode.OK, client.export().status)
        client.export().assertError(HttpStatusCode.TooManyRequests, ApiErrorCode.TOO_MANY_REQUESTS)
    }

    @Test
    fun reportsTooManyPicturesBeforeTheFile() = testGateway(fakes.Catalog(size = 5L * 1024 * 1024 * 1024), fakes.Library(), sharing = fakes.Sharing(), imports = fakes.Imports()) {
        val response = client.export()
        response.assertError(HttpStatusCode.Conflict, ApiErrorCode.EXPORT_TOO_LARGE)
        assertNull(response.headers[HttpHeaders.ContentDisposition])
    }

    @Test
    fun leavesTheNotesOfAnImportOut() = testGateway(fakes.Catalog(), fakes.Library(), sharing = fakes.Sharing(), imports = fakes.Imports()) {
        val imports = client.export("""{"privateNotes":false}""").unzip().getValue("imports.json").decodeToString()
        assertTrue("$CANARY import" in imports && "note" !in imports, imports)
        // The service sent no pages, no rating, and no newer values.
        for (name in listOf("pages", "opinion", "status", "newFacts")) assertFalse("\"$name\"" in imports, imports)
    }

    /** The reader must not take a file without the imports for a complete copy. */
    @Test
    fun reportsMissingImportsBeforeTheFile() {
        val down = object : ImportService by unused() {
            override suspend fun listRuns(message: ListRunsRequest) = throw GrpcStatusCode.UNAVAILABLE.asException("No imports")
        }
        testGateway(fakes.Catalog(), fakes.Library(), sharing = fakes.Sharing(), imports = down) {
            val response = client.export()
            assertEquals(HttpStatusCode.ServiceUnavailable, response.status)
            assertNull(response.headers[HttpHeaders.ContentDisposition])
        }
    }
}
