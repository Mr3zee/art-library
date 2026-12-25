package io.github.mr3zee.artlibrary.gateway.admin

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.assertErrors
import io.github.mr3zee.artlibrary.gateway.gatewayRoutes
import io.github.mr3zee.artlibrary.gateway.json
import io.github.mr3zee.artlibrary.gateway.read
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testAccount
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountRole
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoResponse
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionRequest
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionResponse
import io.github.mr3zee.artlibrary.library.v1.SetRegistrationModeRequest
import io.github.mr3zee.artlibrary.library.v1.SetRegistrationModeResponse
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.client.HttpClient
import io.ktor.client.request.put
import io.ktor.http.HttpStatusCode
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import io.github.mr3zee.artlibrary.library.v1.RegistrationMode as ProtoRegistrationMode

private const val PATH = "/api/v1/admin/registration"

/** `RealAccountAdminApiTest` in `services/all-in-one` has the rules with the real services. */
class RegistrationAdminRoutesTest {
    private var stored: ProtoRegistrationMode = ProtoRegistrationMode.INVITE

    private inner class Administrator : FakeSessions() {
        override suspend fun resolveSession(message: ResolveSessionRequest) =
            ResolveSessionResponse { account = testAccount(AccountRole.ADMINISTRATOR) }

        override suspend fun getInstanceInfo(message: GetInstanceInfoRequest) = GetInstanceInfoResponse {
            name = "Home"
            registrationMode = stored
            hasAccounts = true
        }
    }

    private inner class FakeAdministration : AccountAdministrationService by unused() {
        var failure: GrpcStatusCode? = null

        override suspend fun setRegistrationMode(message: SetRegistrationModeRequest): SetRegistrationModeResponse {
            assertEquals(ACCOUNT_ID, message.administratorId)
            failure?.let { throw it.asException("text") }
            stored = message.registrationMode
            return SetRegistrationModeResponse {}
        }
    }

    private suspend fun HttpClient.send(body: String?) = put(PATH) {
        signedIn()
        body?.let { json(it) }
    }

    /** The same answer as for the other routes of the administration, and no service gets a call. */
    @Test
    fun onlyAdministratorsHaveAccess() = testGateway(accounts = FakeSessions(), accountAdministration = unused()) {
        assertEquals(listOf("PUT $PATH"), gatewayRoutes("x").filter { PATH in it })
        for (body in listOf(null, "{", """{"registrationMode":"OPEN"}""")) {
            client.send(body).assertError(HttpStatusCode.Forbidden, ApiErrorCode.FORBIDDEN, "You don't have access.")
        }
    }

    @Test
    fun setsEachMode() = testGateway(accounts = Administrator(), accountAdministration = FakeAdministration()) {
        for (mode in RegistrationMode.entries) {
            assertEquals(InstanceInfo("Home", mode, hasAccounts = true), client.send("""{"registrationMode":"$mode"}""").read())
        }
    }

    @Test
    fun rejectsUnknownModes() = testGateway(accounts = Administrator(), accountAdministration = unused()) {
        for (body in listOf("{}", """{"registrationMode":"FRIENDS"}""", """{"registrationMode":null}""")) {
            client.send(body).assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
    }

    @Test
    fun convertsTheErrors() {
        val service = FakeAdministration()
        val errors = mapOf(GrpcStatusCode.PERMISSION_DENIED to (403 to ApiErrorCode.FORBIDDEN))
        testGateway(accounts = Administrator(), accountAdministration = service) {
            assertErrors(errors, { service.failure = it }) { client.send("""{"registrationMode":"OPEN"}""") }
        }
    }
}
