package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.github.mr3zee.artlibrary.federation.remote.InstanceConnections
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.flow.first
import kotlinx.rpc.grpc.client.GrpcClient

class InstanceConnectionsTest {
    private var now = 0L
    private val connections = InstanceConnections { now }
    private val clients = mutableListOf<GrpcClient>()
    private val name = domain("b.example")
    private val endpoint = PublicEndpoint(name, 443)

    private fun open() = connections.Connection(grpcClient("$LOOPBACK:1", OpenTelemetry.noop()).also(clients::add))
    private fun keep(domain: String = "b.example") = open().also {
        connections.keep(domain(domain), endpoint, it)
        connections.giveBack(it)
    }

    @AfterTest
    fun close() = clients.forEach { it.shutdownNow() }

    @Test
    fun reusesAConnectionForSomeMinutes() {
        val connection = keep()
        assertSame(connection, connections.take(name, endpoint))
        // Another domain with the same endpoint has its own connection.
        assertNull(connections.take(domain("c.example"), endpoint))
        now += 5.minutes.inWholeNanoseconds
        // A call still runs on it, so it closes later.
        assertNull(connections.take(name, endpoint))
        assertTrue(connection.isOpen)
        connections.giveBack(connection)
        assertFalse(connection.isOpen)
    }

    @Test
    fun closesWhatNobodyUses() {
        val connection = keep()
        now += 59.seconds.inWholeNanoseconds
        connections.closeUnused()
        assertTrue(connection.isOpen)
        now += 1.seconds.inWholeNanoseconds
        connections.closeUnused()
        assertFalse(connection.isOpen)
        assertEquals(0, connections.size)
        val unused = open().also(connections::giveBack)
        assertFalse(unused.isOpen)
    }

    @Test
    fun hasALimit() {
        val first = keep("d0.example")
        val others = List(InstanceConnections.MAX_CONNECTIONS) {
            now++
            keep("d${it + 1}.example")
        }
        assertEquals(InstanceConnections.MAX_CONNECTIONS, connections.size)
        assertFalse(first.isOpen)
        connections.close()
        assertTrue(others.none { it.isOpen })
        keep()
        assertEquals(0, connections.size)
    }

    @Test
    fun removesABrokenConnection() {
        val connection = keep()
        assertSame(connection, connections.take(name, endpoint))
        connections.discard(name, endpoint, connection)
        assertNull(connections.take(name, endpoint))
        connections.giveBack(connection)
        assertFalse(connection.isOpen)
    }
}
