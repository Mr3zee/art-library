package io.github.mr3zee.artlibrary.gateway.admin

import com.google.protobuf.kotlin.toTimestamp
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.admin.ManagedAccount
import io.github.mr3zee.artlibrary.api.admin.ManagedAccountList
import io.github.mr3zee.artlibrary.api.admin.NewPasswordLink
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.assertErrors
import io.github.mr3zee.artlibrary.gateway.gatewayRoutes
import io.github.mr3zee.artlibrary.gateway.json
import io.github.mr3zee.artlibrary.gateway.loggedEvents
import io.github.mr3zee.artlibrary.gateway.read
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testAccount
import io.github.mr3zee.artlibrary.gateway.testConfig
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountRole
import io.github.mr3zee.artlibrary.library.v1.CancelPasswordLinkRequest
import io.github.mr3zee.artlibrary.library.v1.CancelPasswordLinkResponse
import io.github.mr3zee.artlibrary.library.v1.CreatePasswordLinkRequest
import io.github.mr3zee.artlibrary.library.v1.CreatePasswordLinkResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteAccountRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteAccountResponse
import io.github.mr3zee.artlibrary.library.v1.ListManagedAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.ListManagedAccountsResponse
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionRequest
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionResponse
import io.github.mr3zee.artlibrary.library.v1.MarkAccountsSeenRequest
import io.github.mr3zee.artlibrary.library.v1.MarkAccountsSeenResponse
import io.github.mr3zee.artlibrary.library.v1.SetAccountOffRequest
import io.github.mr3zee.artlibrary.library.v1.SetAccountOffResponse
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.client.HttpClient
import io.ktor.client.request.request
import io.ktor.client.statement.HttpResponse
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.time.Instant
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import io.github.mr3zee.artlibrary.library.v1.AccountState as ProtoAccountState
import io.github.mr3zee.artlibrary.library.v1.ManagedAccount as ProtoManagedAccount

private const val PATH = "/api/v1/admin/accounts"

/** `RealAccountAdminApiTest` in `services/all-in-one` has the rules with the real services. */
class AccountAdminRoutesTest {
    private class Administrator : FakeSessions() {
        override suspend fun resolveSession(message: ResolveSessionRequest) =
            ResolveSessionResponse { account = testAccount(AccountRole.ADMINISTRATOR) }
    }

    private class FakeAdministration : AccountAdministrationService by unused() {
        var failure: GrpcStatusCode? = null
        val received = mutableListOf<Any>()

        private fun <T> answer(administratorId: String, call: List<Any>, response: T): T {
            assertEquals(ACCOUNT_ID, administratorId)
            received.add(call)
            failure?.let { throw it.asException("text") }
            return response
        }

        override suspend fun listManagedAccounts(message: ListManagedAccountsRequest) = answer(
            message.administratorId,
            listOf("list"),
            ListManagedAccountsResponse {
                listedAt = time.toTimestamp()
                accounts = listOf(
                    ProtoManagedAccount {
                        id = "b"
                        userName = "bob"
                        displayName = "Bob"
                        role = AccountRole.MEMBER
                        state = ProtoAccountState.OFF
                        createdAt = time.toTimestamp()
                        passwordLinkExpiresAt = time.toTimestamp()
                        new = true
                    },
                )
                unfinishedDeletions = 2
            },
        )

        override suspend fun markAccountsSeen(message: MarkAccountsSeenRequest) =
            answer(message.administratorId, listOf("seen"), MarkAccountsSeenResponse {})

        override suspend fun setAccountOff(message: SetAccountOffRequest) =
            answer(message.administratorId, listOf("off", message.accountId, message.off), SetAccountOffResponse {})

        override suspend fun deleteAccount(message: DeleteAccountRequest) =
            answer(message.administratorId, listOf("delete", message.accountId), DeleteAccountResponse {})

        override suspend fun createPasswordLink(message: CreatePasswordLinkRequest) = answer(
            message.administratorId,
            listOf("link", message.accountId),
            CreatePasswordLinkResponse {
                code = "secret-code"
                expiresAt = time.toTimestamp()
            },
        )

        override suspend fun cancelPasswordLink(message: CancelPasswordLinkRequest) =
            answer(message.administratorId, listOf("cancel", message.accountId), CancelPasswordLinkResponse {})
    }

    private val list = ManagedAccountList(
        listOf(ManagedAccount("b", "bob", "Bob", state = AccountState.OFF, createdAt = time, passwordLinkExpiresAt = time, isNew = true)),
        listedAt = time,
        unfinishedDeletions = 2,
    )

    private suspend fun HttpClient.send(method: String, path: String, body: String? = null): HttpResponse = request("$PATH$path") {
        this.method = HttpMethod(method)
        signedIn()
        body?.let { json(it) }
    }

    /** No service gets a call, and the answer doesn't depend on the route or on the body. `BrowserProtectionTest` has the other rules. */
    @Test
    fun onlyAdministratorsHaveAccess() = testGateway(accounts = FakeSessions(), accountAdministration = unused()) {
        val routes = gatewayRoutes("x").filter { PATH in it }
        assertEquals(6, routes.size)
        for (route in routes) for (body in listOf(null, "{", """{"state":"OFF"}""")) {
            val (method, path) = route.split(' ')
            client.send(method, path.removePrefix(PATH), body)
                .assertError(HttpStatusCode.Forbidden, ApiErrorCode.FORBIDDEN, "You don't have access.")
        }
    }

    @Test
    fun sendsEachChangeAndReturnsTheList() {
        val service = FakeAdministration()
        testGateway(accounts = Administrator(), accountAdministration = service) {
            assertEquals(list, client.send("GET", "").read())
            val changes = mapOf(
                listOf("seen") to client.send("PUT", "/seen", """{"seenAt":"2026-01-01T00:00:00Z"}"""),
                listOf("off", "b", true) to client.send("PUT", "/b/state", """{"state":"OFF"}"""),
                listOf("off", "b", false) to client.send("PUT", "/b/state", """{"state":"ACTIVE"}"""),
                listOf("delete", "b") to client.send("DELETE", "/b"),
                listOf("cancel", "b") to client.send("DELETE", "/b/password-link"),
            )
            for (response in changes.values) assertEquals(list, response.read())
            assertEquals(listOf<Any>(listOf("list")) + changes.keys.flatMap { listOf(it, listOf("list")) }, service.received)
        }
    }

    @Test
    fun returnsTheLinkOneTime() {
        val events = loggedEvents {
            val config = testConfig.copy(publicUrl = "https://b.example/")
            testGateway(accounts = Administrator(), accountAdministration = FakeAdministration(), config = config) {
                val response = client.send("POST", "/b/password-link")
                assertEquals(HttpStatusCode.Created, response.status)
                assertEquals(NewPasswordLink("https://b.example/password#code=secret-code", time), response.read())
            }
        }
        for (event in events) assertFalse("secret-code" in event.formattedMessage, event.formattedMessage)
    }

    @Test
    fun rejectsUnknownStates() = testGateway(accounts = Administrator(), accountAdministration = unused()) {
        for (body in listOf("{}", """{"state":"UNKNOWN"}""", """{"state":"other"}""")) {
            client.send("PUT", "/b/state", body).assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
    }

    @Test
    fun convertsTheErrors() {
        val service = FakeAdministration()
        val errors = mapOf(
            GrpcStatusCode.PERMISSION_DENIED to (403 to ApiErrorCode.FORBIDDEN),
            GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.CONFLICT),
            GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.NOT_FOUND),
        )
        testGateway(accounts = Administrator(), accountAdministration = service) {
            for ((method, path) in listOf("GET" to "", "PUT" to "/seen", "DELETE" to "/b", "POST" to "/b/password-link", "DELETE" to "/b/password-link")) {
                val body = if (path == "/seen") """{"seenAt":"2026-01-01T00:00:00Z"}""" else null
                assertErrors(errors, { service.failure = it }) { client.send(method, path, body) }
            }
        }
    }

    private companion object {
        val time = Instant.parse("2026-12-23T10:00:00.5Z")
    }
}
