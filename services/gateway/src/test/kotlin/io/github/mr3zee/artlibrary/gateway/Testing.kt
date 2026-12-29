package io.github.mr3zee.artlibrary.gateway

import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.friends.v1.FriendsService
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettingsService
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.gateway.auth.SessionCookie
import io.github.mr3zee.artlibrary.gateway.export.ExportLimits
import io.github.mr3zee.artlibrary.library.v1.Account
import io.github.mr3zee.artlibrary.library.v1.AccountRole
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoResponse
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionRequest
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionResponse
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.grpc.health.v1.Health
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.header
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.http.encodeURLParameter
import io.ktor.server.routing.HttpMethodRouteSelector
import io.ktor.server.routing.Route
import io.ktor.server.routing.RoutingNode
import io.ktor.server.routing.getAllRoutes
import io.ktor.server.routing.path
import io.ktor.server.routing.routing
import io.ktor.server.testing.ApplicationTestBuilder
import io.ktor.server.testing.testApplication
import io.github.mr3zee.artlibrary.sync.v1.ImportService
import io.opentelemetry.api.OpenTelemetry
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import kotlinx.serialization.json.Json
import org.slf4j.Logger
import org.slf4j.LoggerFactory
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

/** The token and the account of the session that [FakeSessions] has. */
internal const val TOKEN = "a+b/c=;%"
internal const val ACCOUNT_ID = "account-1"

/** Knows only the session [TOKEN]. */
internal open class FakeSessions(private val wingsOfInstance: List<Wing> = listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES)) : AccountService by unused() {
    val resolved = mutableListOf<String>()

    override suspend fun getInstanceInfo(message: GetInstanceInfoRequest) = GetInstanceInfoResponse { wings = wingsOfInstance }

    override suspend fun resolveSession(message: ResolveSessionRequest): ResolveSessionResponse {
        resolved += message.sessionToken
        if (message.sessionToken != TOKEN) throw GrpcStatusCode.UNAUTHENTICATED.asException("The session ended.")
        return ResolveSessionResponse { account = testAccount(AccountRole.MEMBER) }
    }
}

internal fun testAccount(accountRole: AccountRole) = Account {
    id = ACCOUNT_ID
    userName = "reader"
    displayName = "Reader"
    role = accountRole
}

internal val testConfig = GatewayConfig(LOOPBACK, port = 0, catalogAddress = "unused", libraryAddress = "unused")

/** Runs the gateway with fake backends. [extraRoutes] adds routes that exist only in the test. */
internal fun testGateway(
    catalog: CatalogService = unused(),
    library: LibraryService = unused(),
    accounts: AccountService = FakeSessions(),
    health: Map<String, Health> = emptyMap(),
    config: GatewayConfig = testConfig,
    limits: TimeLimits = TimeLimits(),
    sharing: SharingService = unused(),
    friends: FriendsService = unused(),
    visits: VisitService = unused(),
    instanceSettings: InstanceSettingsService = unused(),
    accountAdministration: AccountAdministrationService = unused(),
    imports: ImportService = unused(),
    telemetry: OpenTelemetry = OpenTelemetry.noop(),
    publicRequests: PublicRequestLimits = PublicRequestLimits(),
    records: RecordService = unused(),
    recordRequests: AccountRequestLimits = recordLimits(config),
    coverUploads: AccountRequestLimits = AccountRequestLimits(),
    exports: ExportLimits = ExportLimits(),
    extraRoutes: Route.() -> Unit = {},
    test: suspend ApplicationTestBuilder.() -> Unit,
) = testApplication {
    application {
        val backends = Backends(catalog, records, library, accounts, sharing, friends, visits, instanceSettings, accountAdministration, imports, health)
        gatewayModule(
            backends, config, telemetry, limits,
            publicRequests = publicRequests, recordRequests = recordRequests, coverUploads = coverUploads, exports = exports,
        )
        routing { extraRoutes() }
    }
    test()
}

/** Returns each route of the gateway as `METHOD path`. [parameter] is the value of each path parameter. */
internal fun gatewayRoutes(parameter: String): List<String> {
    lateinit var nodes: List<RoutingNode>
    val backends = Backends(unused(), unused(), unused(), unused(), unused(), unused(), unused(), unused(), unused(), unused(), health = emptyMap())
    testApplication {
        application {
            gatewayModule(backends, testConfig, OpenTelemetry.noop())
            nodes = routing {}.getAllRoutes()
        }
        startApplication()
    }
    return nodes.map { node ->
        val method = generateSequence(node) { it.parent }.firstNotNullOf { it.selector as? HttpMethodRouteSelector }.method
        "${method.value} ${node.path.replace(Regex("\\{[^}]*}"), parameter)}"
    }
}

/** Adds the cookie of the session [TOKEN]. */
internal fun HttpRequestBuilder.signedIn() = sessionCookie(TOKEN.encodeURLParameter())

internal fun HttpRequestBuilder.sessionCookie(rawValue: String) =
    header(HttpHeaders.Cookie, "other=1; ${SessionCookie.NAME}=$rawValue")

internal fun HttpRequestBuilder.json(body: String) {
    contentType(ContentType.Application.Json)
    setBody(body)
}

internal fun HttpResponse.setCookies(): List<String> = headers.getAll(HttpHeaders.SetCookie).orEmpty()

internal suspend inline fun <reified T> HttpResponse.read(): T = Json.decodeFromString(bodyAsText())

/** Checks that each status of [errors] from the backend becomes the HTTP status and the code. */
internal suspend fun assertErrors(
    errors: Map<GrpcStatusCode, Pair<Int, ApiErrorCode>>,
    fail: (GrpcStatusCode) -> Unit,
    request: suspend () -> HttpResponse,
) {
    val common = mapOf(
        GrpcStatusCode.INVALID_ARGUMENT to (400 to ApiErrorCode.BAD_REQUEST),
        GrpcStatusCode.UNAVAILABLE to (503 to ApiErrorCode.SERVICE_UNAVAILABLE),
        GrpcStatusCode.DEADLINE_EXCEEDED to (504 to ApiErrorCode.SERVICE_UNAVAILABLE),
        GrpcStatusCode.INTERNAL to (500 to ApiErrorCode.INTERNAL),
    )
    for ((grpc, expected) in common + errors) {
        fail(grpc)
        val response = request()
        val error = response.read<ApiError>()
        assertEquals(expected, response.status.value to error.code, "$grpc")
    }
}

/** Returns the log events of all loggers during [block]. */
internal fun loggedEvents(block: () -> Unit): List<ILoggingEvent> {
    val logger = LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME) as ch.qos.logback.classic.Logger
    val appender = ListAppender<ILoggingEvent>().apply { start() }
    logger.addAppender(appender)
    try {
        block()
    } finally {
        logger.detachAppender(appender)
    }
    return appender.list
}

internal suspend fun HttpResponse.assertError(status: HttpStatusCode, code: ApiErrorCode, message: String? = null) {
    assertEquals(status, this.status)
    val error = Json.decodeFromString<ApiError>(bodyAsText())
    assertEquals(code, error.code)
    if (message != null) assertEquals(message, error.message)
}
