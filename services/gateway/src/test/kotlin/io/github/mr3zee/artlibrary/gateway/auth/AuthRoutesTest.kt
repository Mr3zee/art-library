package io.github.mr3zee.artlibrary.gateway.auth

import com.google.protobuf.kotlin.toTimestamp
import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.Invite
import io.github.mr3zee.artlibrary.api.auth.OpenedLetters
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.domain.ValueName
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.TOKEN
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.assertErrors
import io.github.mr3zee.artlibrary.gateway.json
import io.github.mr3zee.artlibrary.gateway.read
import io.github.mr3zee.artlibrary.gateway.sessionCookie
import io.github.mr3zee.artlibrary.gateway.setCookies
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testAccount
import io.github.mr3zee.artlibrary.gateway.testConfig
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.library.v1.AuthenticateRequest
import io.github.mr3zee.artlibrary.library.v1.AuthenticateResponse
import io.github.mr3zee.artlibrary.library.v1.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.library.v1.ChangeOpenedLettersResponse
import io.github.mr3zee.artlibrary.library.v1.ChangePasswordRequest
import io.github.mr3zee.artlibrary.library.v1.ChangePasswordResponse
import io.github.mr3zee.artlibrary.library.v1.CreateInviteRequest
import io.github.mr3zee.artlibrary.library.v1.CreateInviteResponse
import io.github.mr3zee.artlibrary.library.v1.EndSessionRequest
import io.github.mr3zee.artlibrary.library.v1.EndSessionResponse
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoResponse
import io.github.mr3zee.artlibrary.library.v1.GetOpenedLettersRequest
import io.github.mr3zee.artlibrary.library.v1.GetOpenedLettersResponse
import io.github.mr3zee.artlibrary.library.v1.RegisterRequest
import io.github.mr3zee.artlibrary.library.v1.RegisterResponse
import io.github.mr3zee.artlibrary.library.v1.UpdateProfileRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateProfileResponse
import io.github.mr3zee.artlibrary.library.v1.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.library.v1.UsePasswordLinkResponse
import io.github.mr3zee.artlibrary.library.v1.RemovePasswordLetterRequest
import io.github.mr3zee.artlibrary.library.v1.RemovePasswordLetterResponse
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.assertFalse
import kotlin.time.Instant
import kotlinx.serialization.json.Json
import io.github.mr3zee.artlibrary.library.v1.AccountRole as ProtoAccountRole
import io.github.mr3zee.artlibrary.library.v1.RegistrationMode as ProtoRegistrationMode

private const val COOKIE = "art_library_session=a%2Bb%2Fc%3D%3B%25; Max-Age=2592000; Path=/api; HttpOnly; SameSite=Strict"
private const val DELETED_COOKIE = "art_library_session=; Max-Age=0; Path=/api; HttpOnly; SameSite=Strict"

private const val OPENED_LETTERS = "/api/v1/auth/opened-letters"

class AuthRoutesTest {
    private class FakeAccounts : FakeSessions() {
        var failure: GrpcStatusCode? = null
        val requests = mutableListOf<Any>()

        private fun <T> answer(request: Any, response: T): T {
            requests += request
            failure?.let { throw it.asException("text") }
            return response
        }

        override suspend fun getInstanceInfo(message: GetInstanceInfoRequest) = answer(
            message,
            GetInstanceInfoResponse {
                name = "Home"
                registrationMode = ProtoRegistrationMode.INVITE
                hasAccounts = true
            },
        )

        override suspend fun register(message: RegisterRequest) = answer(
            message,
            RegisterResponse {
                account = testAccount(ProtoAccountRole.ADMINISTRATOR)
                sessionToken = TOKEN
            },
        )

        override suspend fun authenticate(message: AuthenticateRequest) = answer(
            message,
            AuthenticateResponse {
                account = testAccount(ProtoAccountRole.MEMBER)
                sessionToken = TOKEN
            },
        )

        override suspend fun endSession(message: EndSessionRequest) = answer(message, EndSessionResponse {})

        override suspend fun updateProfile(message: UpdateProfileRequest) =
            answer(message, UpdateProfileResponse { account = testAccount(ProtoAccountRole.MEMBER) })

        override suspend fun changePassword(message: ChangePasswordRequest) =
            answer(message, ChangePasswordResponse {})

        override suspend fun usePasswordLink(message: UsePasswordLinkRequest) = answer(message, UsePasswordLinkResponse {})

        override suspend fun removePasswordLetter(message: RemovePasswordLetterRequest) =
            answer(message, RemovePasswordLetterResponse { account = testAccount(ProtoAccountRole.MEMBER) })

        override suspend fun getOpenedLetters(message: GetOpenedLettersRequest) =
            answer(message, GetOpenedLettersResponse { letterIds = listOf("b", "a") })

        override suspend fun changeOpenedLetters(message: ChangeOpenedLettersRequest) =
            answer(message, ChangeOpenedLettersResponse { letterIds = message.opened })

        override suspend fun createInvite(message: CreateInviteRequest) = answer(
            message,
            CreateInviteResponse {
                code = "CODE"
                expiresAt = Instant.parse("2026-12-29T10:00:00.5Z").toTimestamp()
            },
        )
    }

    private val accounts = FakeAccounts()
    private val member = Account(ACCOUNT_ID, "reader", "Reader", AccountRole.MEMBER)
    private val registerBody = """{"userName":"reader","password":"0123456789","displayName":" Reader "}"""
    private val loginBody = """{"userName":"R","password":""}"""
    private val passwordBody = """{"currentPassword":"","newPassword":"0123456789"}"""

    @Test
    fun returnsInstance() = testGateway(accounts = accounts) {
        assertEquals(
            InstanceInfo("Home", RegistrationMode.INVITE, hasAccounts = true),
            client.get("/api/v1/instance").read(),
        )
        assertErrors(emptyMap(), { accounts.failure = it }) { client.get("/api/v1/instance") }
    }

    @Test
    fun registers() = testGateway(accounts = accounts) {
        val response = client.post("/api/v1/auth/register") { json(registerBody) }
        assertEquals(HttpStatusCode.Created, response.status)
        assertEquals(member.copy(role = AccountRole.ADMINISTRATOR), response.read())
        assertEquals(listOf(COOKIE), response.setCookies())

        val request = accounts.requests.single() as RegisterRequest
        assertEquals(listOf("reader", "0123456789", "Reader"), request.run { listOf(userName, password, displayName) })
        assertFalse(request.presence.hasInviteCode)
    }

    @Test
    fun sendsInviteCode() = testGateway(accounts = accounts) {
        for (code in listOf(""" " CODE " """, """ " " """, "null")) {
            client.post("/api/v1/auth/register") { json(registerBody.dropLast(1) + ""","inviteCode":$code}""") }
        }
        val codes = accounts.requests.map { it as RegisterRequest }
        assertEquals(listOf(true, false, false), codes.map { it.presence.hasInviteCode })
        assertEquals("CODE", codes.first().inviteCode)
    }

    @Test
    fun reportsErrorsOfRegistration() = testGateway(accounts = accounts) {
        val errors = mapOf(
            GrpcStatusCode.PERMISSION_DENIED to (403 to ApiErrorCode.REGISTRATION_CLOSED),
            GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.INVALID_INVITE),
            GrpcStatusCode.ALREADY_EXISTS to (409 to ApiErrorCode.USER_NAME_TAKEN),
            GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.TOO_MANY_REQUESTS),
        )
        assertErrors(errors, { accounts.failure = it }) {
            client.post("/api/v1/auth/register") { json(registerBody) }.also { assertEquals(emptyList(), it.setCookies()) }
        }
    }

    @Test
    fun checksValuesOfRegistration() = testGateway {
        for ((from, to) in listOf("reader" to "Reader!", "0123456789" to "short", " Reader " to " ")) {
            client.post("/api/v1/auth/register") { json(registerBody.replace("\"$from\"", "\"$to\"")) }
                .assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
    }

    @Test
    fun signsIn() = testGateway(accounts = accounts) {
        // The values break the limits, and the gateway doesn't check them.
        val response = client.post("/api/v1/auth/login") { json(loginBody) }
        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(member, response.read())
        assertEquals(listOf(COOKIE), response.setCookies())
        assertEquals("R", (accounts.requests.single() as AuthenticateRequest).userName)

        val errors = mapOf(
            GrpcStatusCode.UNAUTHENTICATED to (401 to ApiErrorCode.INVALID_CREDENTIALS),
            GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.TOO_MANY_REQUESTS),
        )
        // A failed sign-in doesn't end the current session.
        assertErrors(errors, { accounts.failure = it }) {
            client.post("/api/v1/auth/login") {
                signedIn()
                json(loginBody)
            }.also { assertEquals(emptyList(), it.setCookies()) }
        }
    }

    @Test
    fun signsOut() = testGateway(accounts = accounts) {
        val response = client.post("/api/v1/auth/logout") { signedIn() }
        assertEquals(HttpStatusCode.NoContent, response.status)
        assertEquals(listOf(DELETED_COOKIE), response.setCookies())
        assertEquals("\"cache\"", response.headers["Clear-Site-Data"])
        assertEquals(TOKEN, (accounts.requests.single() as EndSessionRequest).sessionToken)

        val withoutCookie = client.post("/api/v1/auth/logout")
        assertEquals(HttpStatusCode.NoContent, withoutCookie.status)
        assertEquals(emptyList(), withoutCookie.setCookies())
        assertEquals(1, accounts.requests.size)

        // The session still exists, so the user must be able to try again.
        assertErrors(emptyMap(), { accounts.failure = it }) {
            client.post("/api/v1/auth/logout") { signedIn() }.also {
                assertEquals(emptyList(), it.setCookies())
                assertNull(it.headers["Clear-Site-Data"])
            }
        }
    }

    @Test
    fun returnsAccountAndRenewsCookie() = testGateway(accounts = accounts) {
        val response = client.get("/api/v1/auth/me") { signedIn() }
        assertEquals(member, response.read())
        assertEquals(listOf(COOKIE), response.setCookies())
        assertEquals(listOf(TOKEN), accounts.resolved)
    }

    @Test
    fun deletesCookieOfEndedSession() = testGateway(accounts = accounts) {
        for (value in listOf("ended", "", "%zz")) {
            val response = client.get("/api/v1/auth/me") { sessionCookie(value) }
            response.assertError(HttpStatusCode.Unauthorized, ApiErrorCode.UNAUTHENTICATED)
            assertEquals(listOf(DELETED_COOKIE), response.setCookies(), value)
        }
        assertEquals(listOf("ended"), accounts.resolved)
    }

    @Test
    fun keepsCookieWhenLibraryIsNotAvailable() {
        val broken = object : FakeSessions() {
            override suspend fun resolveSession(message: io.github.mr3zee.artlibrary.library.v1.ResolveSessionRequest) =
                throw GrpcStatusCode.UNAVAILABLE.asException()
        }
        testGateway(accounts = broken) {
            val response = client.get("/api/v1/auth/me") { signedIn() }
            response.assertError(HttpStatusCode.ServiceUnavailable, ApiErrorCode.SERVICE_UNAVAILABLE)
            assertEquals(emptyList(), response.setCookies())
        }
    }

    @Test
    fun setsSecureCookieForHttps() =
        testGateway(accounts = accounts, config = testConfig.copy(publicUrl = "HTTPS://books.example")) {
            val cookies = listOf(
                client.get("/api/v1/auth/me") { signedIn() },
                client.post("/api/v1/auth/logout") { signedIn() },
            ).map { it.setCookies().single() }
            assertEquals(listOf(COOKIE, DELETED_COOKIE).map { it.replace("; HttpOnly", "; Secure; HttpOnly") }, cookies)
        }

    @Test
    fun changesProfile() = testGateway(accounts = accounts) {
        val response = client.put("/api/v1/auth/profile") {
            signedIn()
            json("""{"displayName":" New "}""")
        }
        assertEquals(member, response.read())
        val request = accounts.requests.single() as UpdateProfileRequest
        assertEquals(ACCOUNT_ID to "New", request.accountId to request.displayName)

        client.put("/api/v1/auth/profile") {
            signedIn()
            json("""{"displayName":""}""")
        }.assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST, "DISPLAY_NAME: TOO_SHORT, at least 1")
    }

    @Test
    fun changesPassword() = testGateway(accounts = accounts) {
        suspend fun change(body: String) = client.put("/api/v1/auth/password") {
            signedIn()
            json(body)
        }

        assertEquals(HttpStatusCode.NoContent, change(passwordBody).status)
        val request = accounts.requests.single() as ChangePasswordRequest
        assertEquals(
            listOf(ACCOUNT_ID, TOKEN, "", "0123456789"),
            request.run { listOf(accountId, sessionToken, currentPassword, newPassword) },
        )
        change("""{"currentPassword":"a","newPassword":"short"}""")
            .assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)

        val errors = mapOf(
            GrpcStatusCode.PERMISSION_DENIED to (403 to ApiErrorCode.WRONG_PASSWORD),
            GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.TOO_MANY_REQUESTS),
        )
        assertErrors(errors, { accounts.failure = it }) {
            change(passwordBody).also { assertEquals(emptyList(), it.setCookies()) }
        }
        // The session ended after the gateway checked it.
        accounts.failure = GrpcStatusCode.UNAUTHENTICATED
        val ended = change(passwordBody)
        ended.assertError(HttpStatusCode.Unauthorized, ApiErrorCode.UNAUTHENTICATED)
        assertEquals(listOf(DELETED_COOKIE), ended.setCookies())
    }

    @Test
    fun createsInvite() = testGateway(accounts = accounts) {
        val response = client.post("/api/v1/auth/invites") { signedIn() }
        assertEquals(HttpStatusCode.Created, response.status)
        assertEquals(Invite("CODE", Instant.parse("2026-12-29T10:00:00.5Z")), response.read())
        assertEquals(ACCOUNT_ID, (accounts.requests.single() as CreateInviteRequest).accountId)

        val errors = mapOf(GrpcStatusCode.PERMISSION_DENIED to (403 to ApiErrorCode.FORBIDDEN))
        assertErrors(errors, { accounts.failure = it }) { client.post("/api/v1/auth/invites") { signedIn() } }
    }

    @Test
    fun usesAPasswordLink() = testGateway(accounts = accounts) {
        suspend fun use(password: String = "0123456789") =
            client.post("/api/v1/auth/password-link") { json("""{"code":"any","newPassword":"$password"}""") }

        val response = use()
        assertEquals(HttpStatusCode.NoContent, response.status)
        // The user of the link signs in with the new password.
        assertEquals(emptyList(), response.setCookies())
        val request = accounts.requests.single() as UsePasswordLinkRequest
        assertEquals("any" to "0123456789", request.code to request.newPassword)
        assertTrue(request.source.address.isNotEmpty())

        use("short").assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        assertEquals(1, accounts.requests.size)
        val errors = mapOf(
            GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.INVALID_PASSWORD_LINK),
            GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.TOO_MANY_REQUESTS),
        )
        assertErrors(errors, { accounts.failure = it }) { use() }
    }

    @Test
    fun removesThePasswordLetter() = testGateway(accounts = accounts) {
        val response = client.delete("/api/v1/auth/password-letter") { signedIn() }
        assertEquals(member, response.read())
        assertEquals(ACCOUNT_ID, (accounts.requests.single() as RemovePasswordLetterRequest).accountId)
    }

    @Test
    fun keepsTheOpenedLettersOfTheSession() = testGateway(accounts = accounts) {
        assertEquals(OpenedLetters(listOf("b", "a")), client.get(OPENED_LETTERS) { signedIn() }.read())
        assertEquals(ACCOUNT_ID, (accounts.requests.single() as GetOpenedLettersRequest).accountId)

        val response = client.post(OPENED_LETTERS) { signedIn(); json("""{"opened":["c"],"gone":["b"]}""") }
        assertEquals(OpenedLetters(listOf("c")), response.read())
        val change = accounts.requests.last() as ChangeOpenedLettersRequest
        assertEquals(Triple(ACCOUNT_ID, listOf("c"), listOf("b")), Triple(change.accountId, change.opened, change.gone))
        // The body can't name an account.
        client.post(OPENED_LETTERS) { signedIn(); json("""{"opened":["c"],"accountId":"other"}""") }
            .assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        assertEquals(2, accounts.requests.size)
    }

    @Test
    fun refusesWrongIdsOfLettersWithAReason() = testGateway(accounts = accounts) {
        suspend fun refusal(opened: List<String> = emptyList(), gone: List<String> = emptyList()): Triple<ApiErrorReason?, ValueName?, Int?> {
            val response = client.post(OPENED_LETTERS) { signedIn(); json(Json.encodeToString(mapOf("opened" to opened, "gone" to gone))) }
            response.assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
            val error = Json.decodeFromString<ApiError>(response.bodyAsText())
            return Triple(error.reason, error.values?.value, error.values?.max)
        }

        val tooMany = Triple(ApiErrorReason.OUT_OF_RANGE, ValueName.LETTER_COUNT, 100)
        val cases = mapOf(
            listOf("a b") to Triple(ApiErrorReason.WRONG_FORMAT, ValueName.LETTER_ID, null),
            listOf("a".repeat(101)) to Triple(ApiErrorReason.TOO_LONG, ValueName.LETTER_ID, 100),
            List(101) { "$it" } to tooMany,
        )
        for ((ids, expected) in cases) {
            assertEquals(expected, refusal(opened = ids))
            assertEquals(expected, refusal(gone = ids))
        }
        // The two lists count together.
        assertEquals(tooMany, refusal(List(51) { "$it" }, List(50) { "$it" }))
        assertEquals(emptyList(), accounts.requests)

        // 100 IDs of the greatest length fit into a body of this route.
        val most = Json.encodeToString(mapOf("opened" to List(100) { "$it".padStart(100, 'a') }))
        assertEquals(HttpStatusCode.OK, client.post(OPENED_LETTERS) { signedIn(); json(most) }.status)
    }

    @Test
    fun acceptsOnlyJson() = testGateway(accounts = accounts) {
        for (type in listOf("text/plain", "application/problem+json", "application/x-www-form-urlencoded")) {
            client.post("/api/v1/auth/login") {
                contentType(ContentType.parse(type))
                setBody(loginBody.toByteArray())
            }.assertError(HttpStatusCode.UnsupportedMediaType, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE)
        }
        assertEquals(emptyList(), accounts.requests)
    }

    @Test
    fun limitsSizeOfBody() = testGateway(accounts = accounts) {
        client.post("/api/v1/auth/login") { json("""{"userName":"${"a".repeat(16 * 1024)}","password":""}""") }
            .assertError(HttpStatusCode.PayloadTooLarge, ApiErrorCode.PAYLOAD_TOO_LARGE)
    }
}
