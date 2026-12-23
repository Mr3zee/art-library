package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import kotlin.time.Duration.Companion.minutes
import kotlinx.rpc.grpc.client.GrpcClient

/**
 * The connections for visits. A visitor opens many covers, and a new connection for each one costs two round trips and a signature of TLS.
 *
 * A connection goes to one checked address. After [MAX_AGE], the next call looks for the address again. Each domain has its own connections, also
 * when two domains have the same endpoint.
 */
internal class InstanceConnections(private val nanoTime: () -> Long = System::nanoTime) : AutoCloseable {
    private data class Target(val domain: FederationDomain, val endpoint: PublicEndpoint)

    inner class Connection internal constructor(val client: GrpcClient) {
        internal val createdAt = nanoTime()
        internal var usedAt = createdAt
        internal var users = 1
        internal var isKept = false
        internal var isOpen = true
            private set

        internal fun close() {
            isOpen = false
            client.shutdownNow()
        }
    }

    private val kept = HashMap<Target, Connection>()
    private var isClosed = false

    /** Returns an open connection. The caller gives it back with [giveBack]. */
    @Synchronized
    fun take(domain: FederationDomain, endpoint: PublicEndpoint): Connection? {
        val target = Target(domain, endpoint)
        val connection = kept[target] ?: return null
        if (nanoTime() - connection.createdAt >= MAX_AGE.inWholeNanoseconds) {
            drop(target, connection)
            return null
        }
        connection.users++
        connection.usedAt = nanoTime()
        return connection
    }

    /** Offers a connection that worked for the next calls. The caller still gives it back. */
    @Synchronized
    fun keep(domain: FederationDomain, endpoint: PublicEndpoint, connection: Connection) {
        val target = Target(domain, endpoint)
        if (isClosed || target in kept) return
        if (kept.size >= MAX_CONNECTIONS) {
            val (oldTarget, old) = kept.entries.filter { it.value.users == 0 }.minByOrNull { it.value.usedAt } ?: return
            drop(oldTarget, old)
        }
        connection.isKept = true
        kept[target] = connection
    }

    /** The connection doesn't work. The other calls on it can still end. */
    @Synchronized
    fun discard(domain: FederationDomain, endpoint: PublicEndpoint, connection: Connection) {
        val target = Target(domain, endpoint)
        if (kept[target] === connection) drop(target, connection)
    }

    @Synchronized
    fun giveBack(connection: Connection) {
        connection.users--
        connection.closeWhenFree()
    }

    /** Closes the connections that nobody used in the last minute. */
    @Synchronized
    fun closeUnused() {
        val now = nanoTime()
        kept.entries.filter { (_, connection) -> connection.users == 0 && now - connection.usedAt >= MAX_IDLE.inWholeNanoseconds }
            .forEach { (target, connection) -> drop(target, connection) }
    }

    @Synchronized
    override fun close() {
        isClosed = true
        closeAll()
    }

    @Synchronized
    fun closeAll() {
        kept.values.forEach { it.close() }
        kept.clear()
    }

    private fun drop(target: Target, connection: Connection) {
        kept -= target
        connection.isKept = false
        connection.closeWhenFree()
    }

    private fun Connection.closeWhenFree() {
        if (!isKept && users == 0) close()
    }

    @get:Synchronized
    val size: Int get() = kept.size

    internal companion object {
        const val MAX_CONNECTIONS = 32
        val MAX_AGE = 5.minutes
        val MAX_IDLE = 1.minutes
    }
}
