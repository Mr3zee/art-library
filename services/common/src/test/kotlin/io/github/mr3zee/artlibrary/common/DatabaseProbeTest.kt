package io.github.mr3zee.artlibrary.common

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertTimeoutPreemptively
import java.net.InetAddress
import java.net.ServerSocket
import java.time.Duration
import kotlin.test.Test
import kotlin.test.assertFalse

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
            // Without its time limits, the driver waits forever.
            assertTimeoutPreemptively(Duration.ofMinutes(1)) {
                runBlocking { assertFalse(probe(silent.localPort).isAvailable()) }
            }
        }
    }
}
