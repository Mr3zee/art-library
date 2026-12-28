package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.StartupException
import io.ktor.client.request.get
import io.ktor.client.request.head
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.nio.file.Files
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotEquals

class WebAppTest {
    @TempDir
    lateinit var parent: File

    private lateinit var dir: File

    @BeforeTest
    fun createFiles() {
        parent.resolve("secret.txt").writeText("secret")
        dir = parent.resolve("web")
        dir.resolve("assets").mkdirs()
        dir.resolve("index.html").writeText("<html>page</html>")
        dir.resolve("assets/app-1a2b.js").writeText("run()")
    }

    private fun testWebApp(test: suspend io.ktor.server.testing.ApplicationTestBuilder.() -> Unit) =
        testGateway(config = testConfig.copy(webDir = dir), test = test)

    @Test
    fun servesPageForPathsOfTheWebApp() = testWebApp {
        for (path in listOf("/", "/index.html", "/shelf/1", "/apiary")) {
            val response = client.get(path)
            assertEquals("<html>page</html>", response.bodyAsText(), path)
            assertEquals(ContentType.Text.Html, response.contentType()?.withoutParameters(), path)
            assertEquals(listOf("no-cache"), response.headers.getAll(HttpHeaders.CacheControl), path)
            assertEquals("nosniff", response.headers["X-Content-Type-Options"], path)
        }
        assertEquals(HttpStatusCode.OK, client.head("/").status)
    }

    @Test
    fun limitsWhatThePageLoads() = testWebApp {
        for (path in listOf("/", "/shelf/1", "/assets/app-1a2b.js")) {
            val policy = client.get(path).headers.getAll("Content-Security-Policy").orEmpty().single()
            val directives = policy.split("; ").associate { it.substringBefore(' ') to it.substringAfter(' ') }
            assertEquals("'none'", directives["default-src"], path)
            assertEquals("'self'", directives["script-src"], path)
            assertEquals("'self' data: blob:", directives["img-src"], path)
            // The first picture of the page is HTML with a style sheet, see the test of web/firstPicture.ts.
            assertEquals("'self' 'unsafe-inline'", directives["style-src"], path)
            assertEquals("'none'", directives["style-src-attr"], path)
            assertEquals("'none'", directives["frame-ancestors"], path)
        }
    }

    @Test
    fun cachesAssets() = testWebApp {
        val response = client.get("/assets/app-1a2b.js")
        assertEquals("run()", response.bodyAsText())
        assertEquals("max-age=31536000, public, immutable", response.headers[HttpHeaders.CacheControl])
    }

    @Test
    fun hasNoPageForMissingAssetsAndApiPaths() = testWebApp {
        for (path in listOf("/assets/app-old.js", "/api", "/api/v1/nothing", "/api/v2/health", "/%61pi/v1/nothing", "//api")) {
            client.get("http://localhost$path").assertError(HttpStatusCode.NotFound, ApiErrorCode.NOT_FOUND)
        }
        assertEquals("""{"status":"ok"}""", client.get("/api/v1/health").bodyAsText())
    }

    @Test
    fun hidesFilesOutsideOfTheDirectory() = testWebApp {
        for (path in listOf("/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/assets/..%2f..%2fsecret.txt")) {
            assertNotEquals("secret", client.get(path).bodyAsText(), path)
        }
    }

    @Test
    fun followsNoLinkOutOfTheDirectory() {
        Files.createSymbolicLink(dir.resolve("link.txt").toPath(), parent.resolve("secret.txt").toPath())
        Files.createSymbolicLink(dir.resolve("assets/up").toPath(), parent.toPath())
        Files.createSymbolicLink(dir.resolve("inside.js").toPath(), dir.resolve("assets/app-1a2b.js").toPath())
        // The configured directory itself can be a link.
        val link = Files.createSymbolicLink(parent.resolve("current").toPath(), dir.toPath()).toFile()
        for (root in listOf(dir, link)) testGateway(config = testConfig.copy(webDir = root)) {
            for (path in listOf("/link.txt", "/assets/up/secret.txt")) {
                val response = client.get(path)
                assertEquals(HttpStatusCode.Forbidden, response.status, path)
                assertEquals("", response.bodyAsText(), path)
            }
            assertEquals("run()", client.get("/inside.js").bodyAsText())
        }
    }

    @Test
    fun servesOnlyApiWithoutDirectory() = testGateway {
        client.get("/").assertError(HttpStatusCode.NotFound, ApiErrorCode.NOT_FOUND)
    }

    @Test
    fun checksConfiguration() {
        fun config(vararg variables: Pair<String, String>) = GatewayConfig.fromEnvironment(Environment(mapOf(*variables)))

        assertEquals(GatewayConfig("127.0.0.1", 8480, "127.0.0.1:8481", "127.0.0.1:8482"), config())
        assertEquals(dir, config("GATEWAY_WEB_DIR" to dir.path).webDir)
        assertFailsWith<StartupException> { config("GATEWAY_WEB_DIR" to parent.path) }
        assertEquals("https://a.example", config("GATEWAY_PUBLIC_URL" to "https://a.example").publicUrl)
        assertFailsWith<StartupException> { config("GATEWAY_PUBLIC_URL" to "a.example") }
        assertEquals(2, config().recordRequestsPerSecond)
        assertEquals(1_000, config("GATEWAY_RECORD_REQUESTS_PER_SECOND" to "1000").recordRequestsPerSecond)
        for (wrong in listOf("0", "1001", "-1", "many")) {
            assertFailsWith<StartupException>(wrong) { config("GATEWAY_RECORD_REQUESTS_PER_SECOND" to wrong) }
        }
    }
}
