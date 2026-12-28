package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.READINESS
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.account.RegistrationMode
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse.ServingStatus
import io.grpc.health.v1.invoke
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.withService

class LibraryServerTest {
    @Test
    fun isReadyAfterMigration() {
        TestServer().use { server ->
            val readiness = runBlocking {
                server.client.withService<Health>().check(HealthCheckRequest { service = READINESS })
            }
            assertEquals(ServingStatus.SERVING, readiness.status)
        }
    }

    @Test
    fun readsConfiguration() {
        fun config(vararg variables: Pair<String, String>) =
            LibraryConfig.fromEnvironment(Environment(mapOf("LIBRARY_DB_PASSWORD" to "x", *variables)))

        assertEquals("Art Library", config().instanceName)
        assertEquals(RegistrationMode.INVITE, config("REGISTRATION_MODE" to "").firstRegistrationMode)
        val custom = config("INSTANCE_NAME" to "Home", "REGISTRATION_MODE" to "closed")
        assertEquals("Home", custom.instanceName)
        assertEquals(RegistrationMode.CLOSED, custom.firstRegistrationMode)
        assertFailsWith<StartupException> { config("REGISTRATION_MODE" to "friends") }
        assertEquals(64, config("CRATE_MAX_BOOKS" to "").maxCrateItems)
        assertEquals(24, config("CRATE_MAX_BOOKS" to "24").maxCrateItems)
        for (wrong in listOf("23", "1001", "many")) assertFailsWith<StartupException> { config("CRATE_MAX_BOOKS" to wrong) }
        assertEquals(50, config("CARD_MAX_CROSSED_OUT_LINES" to "").maxCrossedOutLines)
        assertEquals(1, config("CARD_MAX_CROSSED_OUT_LINES" to "1").maxCrossedOutLines)
        for (wrong in listOf("0", "1001", "many")) assertFailsWith<StartupException> { config("CARD_MAX_CROSSED_OUT_LINES" to wrong) }
    }

    @Test
    fun readsTheWingsOfTheInstance() {
        fun wings(text: String) =
            LibraryConfig.fromEnvironment(Environment(mapOf("LIBRARY_DB_PASSWORD" to "x", "LIBRARY_OPEN_WINGS" to text))).instanceWings

        assertEquals(setOf(Wing.BOOKS, Wing.VIDEO), wings(""))
        assertEquals(setOf(Wing.BOOKS), wings("books"))
        assertEquals(Wing.entries.toSet(), wings("games, Books,VIDEO"))
        // Each instance has the books.
        for (wrong in listOf("video", "books,films", "books,", "all")) assertFailsWith<StartupException>(wrong) { wings(wrong) }
    }

    /** The other services ask for the wings. They have no setting for them. */
    @Test
    fun tellsTheWingsOfTheInstance() = runBlocking {
        for (wings in listOf(setOf(Wing.BOOKS), Wing.entries.toSet())) TestServer(instanceWings = wings).use { server ->
            val answer = server.accounts.getInstanceInfo(GetInstanceInfoRequest {}).wings
            assertEquals(wings.map { it.name }, answer.map { it.toString() })
        }
    }
}
