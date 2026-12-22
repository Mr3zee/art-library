package io.github.mr3zee.artlibrary.gateway

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.HealthResponse
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.application.ApplicationCall
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import org.slf4j.Logger
import org.slf4j.LoggerFactory
import kotlin.test.Test
import kotlin.test.assertEquals

class ApiErrorsTest {
    private suspend fun ApplicationCall.echo() = respond(receive<HealthResponse>())

    @Test
    fun acceptsValidJson() = testGateway(extraRoutes = { post("/echo") { call.echo() } }) {
        val response = client.post("/echo") {
            contentType(ContentType.Application.Json)
            setBody("""{"status":"ok"}""")
        }
        assertEquals("""{"status":"ok"}""", response.bodyAsText())
    }

    @Test
    fun rejectsMalformedJson() = testGateway(extraRoutes = { post("/echo") { call.echo() } }) {
        for (body in listOf("""{"status":""", """{"other":1}""", "")) {
            client.post("/echo") {
                contentType(ContentType.Application.Json)
                setBody(body)
            }.assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
    }

    @Test
    fun rejectsUnsupportedContentType() = testGateway(extraRoutes = { post("/echo") { call.echo() } }) {
        client.post("/echo") {
            contentType(ContentType.Application.Xml)
            setBody("<a/>")
        }.assertError(HttpStatusCode.UnsupportedMediaType, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE)
    }

    @Test
    fun rejectsMissingContentType() = testGateway(extraRoutes = { post("/echo") { call.echo() } }) {
        client.post("/echo") { setBody("""{"status":"ok"}""".toByteArray()) }
            .assertError(HttpStatusCode.UnsupportedMediaType, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE)
    }

    @Test
    fun rejectsWrongMethod() = testGateway {
        client.post("/api/v1/health").assertError(HttpStatusCode.MethodNotAllowed, ApiErrorCode.METHOD_NOT_ALLOWED)
    }

    @Test
    fun returnsJsonForUnknownPath() = testGateway {
        client.get("/api/v1/nothing").assertError(HttpStatusCode.NotFound, ApiErrorCode.NOT_FOUND)
    }

    @Test
    fun keepsNotFoundBodyOfRoute() = testGateway(
        extraRoutes = {
            get("/book") {
                call.respond(HttpStatusCode.NotFound, ApiError(ApiErrorCode.EDITION_NOT_FOUND, "No such book."))
            }
        },
    ) {
        client.get("/book").assertError(HttpStatusCode.NotFound, ApiErrorCode.EDITION_NOT_FOUND, "No such book.")
    }

    @Test
    fun logsServerErrorsWithCause() {
        val logger = LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME) as ch.qos.logback.classic.Logger
        val appender = ListAppender<ILoggingEvent>().apply { start() }
        logger.addAppender(appender)
        try {
            testGateway(
                extraRoutes = {
                    get("/fail/{status}") {
                        val status = HttpStatusCode.fromValue(call.parameters["status"]!!.toInt())
                        throw ApiException(status, ApiErrorCode.SERVICE_UNAVAILABLE, "text", IllegalStateException("cause"))
                    }
                },
            ) {
                for (status in listOf(499, 503, 504)) client.get("/fail/$status?secret=1")
            }
        } finally {
            logger.detachAppender(appender)
        }
        val warnings = appender.list.filter { it.level == Level.WARN && "failed" in it.formattedMessage }
        assertEquals(
            listOf("GET /fail/503 failed: 503 Service Unavailable", "GET /fail/504 failed: 504 Gateway Timeout"),
            warnings.map { it.formattedMessage },
        )
        assertEquals(listOf("cause", "cause"), warnings.map { it.throwableProxy.cause.message })
    }

    @Test
    fun hidesUnexpectedExceptions() = testGateway(extraRoutes = { get("/bug") { error("secret") } }) {
        client.get("/bug")
            .assertError(HttpStatusCode.InternalServerError, ApiErrorCode.INTERNAL, "The server has an internal error.")
    }
}
