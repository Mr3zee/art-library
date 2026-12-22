package io.github.mr3zee.artlibrary.common

import kotlinx.coroutines.runBlocking
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds
import kotlin.time.measureTime

class DatabaseProbeTest {
    private fun probe(port: Int) = DatabaseProbe(DatabaseConfig("jdbc:postgresql://$LOOPBACK:$port/db", "user", "password"))

    @Test
    fun reportsRefusedConnection() = runBlocking {
        val port = ServerSocket(0, 1, InetAddress.getByName(LOOPBACK)).use { it.localPort }
        assertFalse(probe(port).isAvailable())
    }

    @Test
    fun givesUpWhenTheDatabaseDoesNotAnswer() {
        // The system accepts the connection, but nobody answers.
        ServerSocket(0, 1, InetAddress.getByName(LOOPBACK)).use { silent ->
            val time = measureTime { runBlocking { assertFalse(probe(silent.localPort).isAvailable()) } }
            assertTrue(time < 4.seconds, "$time")
        }
    }
}
