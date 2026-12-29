package io.github.mr3zee.artlibrary.gateway.admin

import com.google.protobuf.kotlin.Timestamp
import com.google.protobuf.kotlin.invoke
import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.federation.AccountFederation
import io.github.mr3zee.artlibrary.api.federation.AccountFederationList
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.api.federation.InstanceError
import io.github.mr3zee.artlibrary.api.federation.InstanceErrorKind
import io.github.mr3zee.artlibrary.api.federation.InstanceKey
import io.github.mr3zee.artlibrary.api.federation.InstanceRule
import io.github.mr3zee.artlibrary.api.federation.KnownInstance
import io.github.mr3zee.artlibrary.api.federation.ProxyState
import io.github.mr3zee.artlibrary.api.federation.Reachability
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.federation.SelfTestCheck
import io.github.mr3zee.artlibrary.api.federation.SelfTestOutcome
import io.github.mr3zee.artlibrary.api.federation.SelfTestReason
import io.github.mr3zee.artlibrary.api.federation.SelfTestReport
import io.github.mr3zee.artlibrary.api.federation.SelfTestResult
import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.asRefusal
import io.github.mr3zee.artlibrary.friends.v1.AddInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.AddInstanceRuleResponse
import io.github.mr3zee.artlibrary.friends.v1.FinishKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.FinishKeyRotationResponse
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsRequest
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsResponse
import io.github.mr3zee.artlibrary.friends.v1.InstanceReachability
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettings
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettingsService
import io.github.mr3zee.artlibrary.friends.v1.ListAccountRulesRequest
import io.github.mr3zee.artlibrary.friends.v1.ListAccountRulesResponse
import io.github.mr3zee.artlibrary.friends.v1.RunSelfTestRequest
import io.github.mr3zee.artlibrary.friends.v1.RunSelfTestResponse
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationResponse
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationResponse
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.TimeLimits
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.assertErrors
import io.github.mr3zee.artlibrary.gateway.gatewayRoutes
import io.github.mr3zee.artlibrary.gateway.json
import io.github.mr3zee.artlibrary.gateway.read
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testAccount
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.AccountRole
import io.github.mr3zee.artlibrary.library.v1.ListAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.ListAccountsResponse
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionRequest
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionResponse
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.client.HttpClient
import io.ktor.client.request.request
import io.ktor.client.statement.HttpResponse
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Instant
import kotlinx.coroutines.delay
import kotlinx.rpc.grpc.GrpcStatusCode
import io.github.mr3zee.artlibrary.friends.v1.FederationMode as ProtoFederationMode
import io.github.mr3zee.artlibrary.friends.v1.InstanceError as ProtoInstanceError
import io.github.mr3zee.artlibrary.friends.v1.InstanceErrorKind as ProtoInstanceErrorKind
import io.github.mr3zee.artlibrary.friends.v1.InstanceKey as ProtoInstanceKey
import io.github.mr3zee.artlibrary.friends.v1.InstanceRule as ProtoInstanceRule
import io.github.mr3zee.artlibrary.friends.v1.KnownInstance as ProtoKnownInstance
import io.github.mr3zee.artlibrary.friends.v1.RuleList as ProtoRuleList
import io.github.mr3zee.artlibrary.friends.v1.SelfTestCheck as ProtoSelfTestCheck
import io.github.mr3zee.artlibrary.friends.v1.SelfTestOutcome as ProtoSelfTestOutcome
import io.github.mr3zee.artlibrary.friends.v1.SelfTestReason as ProtoSelfTestReason
import io.github.mr3zee.artlibrary.friends.v1.SelfTestResult as ProtoSelfTestResult

private const val PATH = "/api/v1/admin/federation"

/** `RealFederationAdminApiTest` in `services/all-in-one` has the rules with the real services. */
class FederationAdminRoutesTest {
    private class Administrator : FakeSessions() {
        override suspend fun resolveSession(message: ResolveSessionRequest) =
            ResolveSessionResponse { account = testAccount(AccountRole.ADMINISTRATOR) }

        override suspend fun listAccounts(message: ListAccountsRequest): ListAccountsResponse {
            assertEquals(ACCOUNT_ID, message.accountId)
            return ListAccountsResponse { accounts = listOf(testAccount(AccountRole.ADMINISTRATOR)) }
        }
    }

    private class FakeSettings(private val time: Duration = Duration.ZERO) : InstanceSettingsService by unused() {
        var failure: GrpcStatusCode? = null
        var reason: RefusalReason? = null
        val received = mutableListOf<Any>()
        private var disabled = emptyList<String>()

        private suspend fun answer(message: Any): InstanceSettings {
            received += message
            delay(time)
            failure?.let { code -> throw code.asRefusal("text", Refusal(reason)) }
            return InstanceSettings {
                domain = "a.example"
                mode = ProtoFederationMode.ALLOWLIST
                key = ProtoInstanceKey {
                    id = "old"
                    backupConfirmed = true
                    rotationWaits = true
                    document = "{}"
                    nextKeyId = "new"
                    currentSince = Timestamp { seconds = 60 }
                }
                rules = listOf(ProtoInstanceRule { id = "1"; list = ProtoRuleList.BLOCK; pattern = "*.b.example" })
                knownInstances = listOf(
                    ProtoKnownInstance {
                        domain = "c.example"
                        reachability = InstanceReachability.NOT_REACHABLE
                        lastError = ProtoInstanceError { kind = ProtoInstanceErrorKind.CLOCK_SKEW; day = "2026-12-23" }
                        newLock = true
                    },
                )
                endpoint = "books.a.example:443"
                endpointsVersion = 7
                ownKeyRejectedSince = "2026-12-22"
            }
        }

        override suspend fun getInstanceSettings(message: GetInstanceSettingsRequest) =
            answer(message).let { GetInstanceSettingsResponse { settings = it } }

        override suspend fun addInstanceRule(message: AddInstanceRuleRequest) =
            answer(message.list to message.pattern).let { AddInstanceRuleResponse { settings = it } }

        override suspend fun startKeyRotation(message: StartKeyRotationRequest) =
            answer(message.keyId).let { StartKeyRotationResponse { settings = it } }

        override suspend fun finishKeyRotation(message: FinishKeyRotationRequest) =
            answer(message.keyId).let { FinishKeyRotationResponse { settings = it } }

        override suspend fun setAccountFederation(message: SetAccountFederationRequest): SetAccountFederationResponse {
            disabled = if (message.enabled) emptyList() else listOf(message.accountId)
            return SetAccountFederationResponse {}
        }

        override suspend fun listAccountRules(message: ListAccountRulesRequest) =
            ListAccountRulesResponse { disabledAccountIds = disabled }

        override suspend fun runSelfTest(message: RunSelfTestRequest): RunSelfTestResponse {
            val _ = answer(message)
            return RunSelfTestResponse {
                results = listOf(
                    ProtoSelfTestResult { check = ProtoSelfTestCheck.DNS; outcome = ProtoSelfTestOutcome.OK },
                    ProtoSelfTestResult {
                        check = ProtoSelfTestCheck.HTTP2
                        outcome = ProtoSelfTestOutcome.FAILED
                        reason = ProtoSelfTestReason.NO_HTTP2
                    },
                )
                outsideCommand = "curl"
            }
        }
    }

    private val settings = FederationSettings(
        domain = "a.example",
        mode = FederationMode.ALLOWLIST,
        key = InstanceKey("old", backupConfirmed = true, rotationWaits = true, document = "{}", nextKeyId = "new", currentSince = Instant.fromEpochSeconds(60)),
        rules = listOf(InstanceRule("1", RuleList.BLOCK, "*.b.example")),
        knownInstances = listOf(
            KnownInstance("c.example", Reachability.NOT_REACHABLE, InstanceError(InstanceErrorKind.CLOCK_SKEW, "2026-12-23"), newLock = true),
        ),
        endpoint = "books.a.example:443",
        endpointsVersion = 7,
        ownKeyRejectedSince = "2026-12-22",
        proxy = ProxyState.NO_PROBLEM,
    )

    private suspend fun HttpClient.send(method: String, path: String, body: String? = null): HttpResponse = request("$PATH$path") {
        this.method = HttpMethod(method)
        signedIn()
        body?.let { json(it) }
    }

    /** No service gets a call, and the answer doesn't depend on the route or on the body. `BrowserProtectionTest` has the other rules. */
    @Test
    fun onlyAdministratorsHaveAccess() = testGateway(accounts = FakeSessions(), instanceSettings = unused()) {
        val routes = gatewayRoutes("x").filter { PATH in it }
        assertEquals(10, routes.size)
        for (route in routes) for (body in listOf(null, "{", """{"mode":"OFF"}""")) {
            val (method, path) = route.split(' ')
            client.send(method, path.removePrefix(PATH), body)
                .assertError(HttpStatusCode.Forbidden, ApiErrorCode.FORBIDDEN, "You don't have access.")
        }
    }

    @Test
    fun convertsTheSettings() {
        val service = FakeSettings()
        testGateway(accounts = Administrator(), instanceSettings = service) {
            assertEquals(settings, client.send("GET", "").read())
            assertEquals(settings, client.send("POST", "/rules", """{"list":"ALLOW","pattern":" *.b.example "}""").read())
            assertEquals(ProtoRuleList.ALLOW to "*.b.example", service.received.last())
            assertEquals(settings, client.send("POST", "/key/rotation", """{"keyId":"old"}""").read())
            assertEquals("old", service.received.last())
            assertEquals(settings, client.send("POST", "/key/rotation/finish", """{"keyId":"new"}""").read())
            assertEquals("new", service.received.last())
        }
    }

    @Test
    fun rejectsUnknownValues() = testGateway(accounts = Administrator(), instanceSettings = unused()) {
        client.send("POST", "/key/rotation", "{}").assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        for (mode in listOf("UNKNOWN", "other")) {
            client.send("PUT", "/mode", """{"mode":"$mode"}""").assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
        for ((list, pattern) in listOf("UNKNOWN" to "b.example", "BLOCK" to "https://b.example")) {
            client.send("POST", "/rules", """{"list":"$list","pattern":"$pattern"}""").assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
    }

    @Test
    fun changesAnAccount() = testGateway(accounts = Administrator(), instanceSettings = FakeSettings()) {
        fun list(isEnabled: Boolean) = AccountFederationList(listOf(AccountFederation(ACCOUNT_ID, "reader", "Reader", isEnabled)))
        assertEquals(list(true), client.send("GET", "/accounts").read())
        assertEquals(list(false), client.send("PUT", "/accounts/$ACCOUNT_ID", """{"enabled":false}""").read())
        assertEquals(list(false), client.send("GET", "/accounts").read())
    }

    @Test
    fun convertsTheErrors() {
        val service = FakeSettings()
        val errors = mapOf(
            GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.CONFLICT),
            GrpcStatusCode.ABORTED to (409 to ApiErrorCode.CONFLICT),
            GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.TOO_MANY_REQUESTS),
        )
        testGateway(accounts = Administrator(), instanceSettings = service) {
            assertErrors(errors, { service.failure = it }) { client.send("POST", "/key/rotation/finish", """{"keyId":"x"}""") }
            assertErrors(errors, { service.failure = it }) { client.send("POST", "/self-test") }
        }
    }

    /** The app makes its text from the reason, so each one must arrive. An error without a reason has none. */
    @Test
    fun sendsTheReasonOfARefusal() {
        val service = FakeSettings()
        testGateway(accounts = Administrator(), instanceSettings = service) {
            suspend fun error() = client.send("POST", "/key/rotation", """{"keyId":"x"}""").read<ApiError>()
            for (reason in RefusalReason.entries) {
                service.failure = GrpcStatusCode.FAILED_PRECONDITION
                service.reason = reason
                assertEquals(ApiError(ApiErrorCode.CONFLICT, "text", ApiErrorReason.valueOf(reason.name)), error())
            }
            service.reason = null
            assertEquals(ApiError(ApiErrorCode.CONFLICT, "text"), error())
        }
    }

    @Test
    fun selfTestHasMoreTime() = testGateway(
        accounts = Administrator(), instanceSettings = FakeSettings(500.milliseconds), limits = TimeLimits(request = 200.milliseconds),
    ) {
        client.send("GET", "").assertError(HttpStatusCode.GatewayTimeout, ApiErrorCode.SERVICE_UNAVAILABLE)
        val results = listOf(
            SelfTestResult(SelfTestCheck.DNS, SelfTestOutcome.OK),
            SelfTestResult(SelfTestCheck.HTTP2, SelfTestOutcome.FAILED, SelfTestReason.NO_HTTP2),
        )
        assertEquals(SelfTestReport(results, "curl"), client.send("POST", "/self-test").read())
    }
}
