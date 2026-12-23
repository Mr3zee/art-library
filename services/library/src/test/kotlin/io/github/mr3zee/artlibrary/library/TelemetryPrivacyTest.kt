package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.TelemetryRecorder
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals

class TelemetryPrivacyTest {
    /** The database puts the values of the row into its error. */
    @Test
    fun databaseErrorHasNoUserName() = TelemetryRecorder("library").use { recorder ->
        val name = "canaryname"
        lateinit var token: String
        TestServer(telemetry = recorder.telemetry).use { server ->
            runBlocking {
                server.register("first")
                token = server.signIn("first").sessionToken
                server.resolve(token)
                server.execute("ALTER TABLE account ADD CONSTRAINT no_canary CHECK (user_name <> '$name')")
                assertStatus(GrpcStatusCode.INTERNAL) { server.register(name) }
                server.execute("CREATE UNIQUE INDEX one_display_name ON account (display_name)")
                assertStatus(GrpcStatusCode.INTERNAL) { server.register("second") }
                server.execute("ALTER TABLE session RENAME TO old_session")
                assertStatus(GrpcStatusCode.INTERNAL) { server.resolve(token) }
            }
        }
        val secrets = mapOf("user name" to name, "second name" to "second", "session" to token, "password" to PASSWORD)
        assertEquals("", recorder.leaks(secrets).joinToString("\n"))
        for (log in listOf(recorder.console.joinToString("\n"), recorder.exported("logs"))) {
            assertContains(log, "SQL state 23514, constraint no_canary")
            assertContains(log, "The call artlibrary.library.v1.AccountService/Register failed")
        }
        assertContains(recorder.exported("traces"), "artlibrary.library.v1.AccountService/Register")
        assertContains(recorder.exported("metrics"), "rpc.server.")
    }
}
