package io.github.mr3zee.artlibrary.gateway.admin

import com.google.protobuf.kotlin.toTimestamp
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.admin.OpenInvite
import io.github.mr3zee.artlibrary.api.admin.OpenInviteList
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.assertErrors
import io.github.mr3zee.artlibrary.gateway.gatewayRoutes
import io.github.mr3zee.artlibrary.gateway.read
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testAccount
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountRole
import io.github.mr3zee.artlibrary.library.v1.CancelInviteRequest
import io.github.mr3zee.artlibrary.library.v1.CancelInviteResponse
import io.github.mr3zee.artlibrary.library.v1.ListOpenInvitesRequest
import io.github.mr3zee.artlibrary.library.v1.ListOpenInvitesResponse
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
import kotlin.time.Instant
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import io.github.mr3zee.artlibrary.library.v1.OpenInvite as ProtoOpenInvite

private const val PATH = "/api/v1/admin/invites"

/** `RealAccountAdminApiTest` in `services/all-in-one` has the rules with the real services. */
class InviteAdminRoutesTest {
    private class Administrator : FakeSessions() {
        override suspend fun resolveSession(message: ResolveSessionRequest) =
            ResolveSessionResponse { account = testAccount(AccountRole.ADMINISTRATOR) }
    }

    private class FakeAdministration : AccountAdministrationService by unused() {
        var failure: GrpcStatusCode? = null
        val canceled = mutableListOf<String>()

        override suspend fun listOpenInvites(message: ListOpenInvitesRequest): ListOpenInvitesResponse {
            assertEquals(ACCOUNT_ID, message.administratorId)
            failure?.let { throw it.asException("text") }
            return ListOpenInvitesResponse {
                invites = listOf(
                    ProtoOpenInvite {
                        id = "a"
                        expiresAt = time.toTimestamp()
                        createdBy = "ann"
                    },
                    ProtoOpenInvite {
                        id = "b"
                        expiresAt = time.toTimestamp()
                    },
                )
            }
        }

        override suspend fun cancelInvite(message: CancelInviteRequest): CancelInviteResponse {
            assertEquals(ACCOUNT_ID, message.administratorId)
            failure?.let { throw it.asException("text") }
            canceled += message.inviteId
            return CancelInviteResponse {}
        }
    }

    private val list = OpenInviteList(listOf(OpenInvite("a", time, "ann"), OpenInvite("b", time)))

    private suspend fun HttpClient.send(method: String, path: String): HttpResponse = request("$PATH$path") {
        this.method = HttpMethod(method)
        signedIn()
    }

    /** The same answer as for the other routes of the administration, and no service gets a call. */
    @Test
    fun onlyAdministratorsHaveAccess() = testGateway(accounts = FakeSessions(), accountAdministration = unused()) {
        val routes = gatewayRoutes("x").filter { PATH in it }
        assertEquals(setOf("GET $PATH", "DELETE $PATH/x"), routes.toSet())
        for (route in routes) {
            val (method, path) = route.split(' ')
            client.send(method, path.removePrefix(PATH)).assertError(HttpStatusCode.Forbidden, ApiErrorCode.FORBIDDEN, "You don't have access.")
        }
    }

    @Test
    fun listsAndCancelsInvites() {
        val service = FakeAdministration()
        testGateway(accounts = Administrator(), accountAdministration = service) {
            assertEquals(list, client.send("GET", "").read())
            assertEquals(emptyList(), service.canceled)
            assertEquals(list, client.send("DELETE", "/a").read())
            assertEquals(listOf("a"), service.canceled)
        }
    }

    @Test
    fun convertsTheErrors() {
        val service = FakeAdministration()
        val errors = mapOf(
            GrpcStatusCode.PERMISSION_DENIED to (403 to ApiErrorCode.FORBIDDEN),
            GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.NOT_FOUND),
        )
        testGateway(accounts = Administrator(), accountAdministration = service) {
            for ((method, path) in listOf("GET" to "", "DELETE" to "/a")) assertErrors(errors, { service.failure = it }) { client.send(method, path) }
        }
    }

    private companion object {
        val time = Instant.parse("2026-12-23T10:00:00.5Z")
    }
}
