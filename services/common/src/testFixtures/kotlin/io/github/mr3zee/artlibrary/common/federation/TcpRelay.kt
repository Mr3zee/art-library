package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.LOOPBACK
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.Collections
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/** Forwards the bytes of each connection to [backend], until [cutSilently]. */
class TcpRelay(private val backend: Int) : AutoCloseable {
    private class Link(val client: Socket, val target: Socket) {
        @Volatile
        var isDead = false
    }

    private val server = ServerSocket(0, 50, InetAddress.getByName(LOOPBACK))
    private val links: MutableList<Link> = Collections.synchronizedList(mutableListOf())
    private val accepted = AtomicInteger()
    val port: Int get() = server.localPort
    val connections: Int get() = accepted.get()

    init {
        run("accept") {
            while (true) {
                val link = Link(server.accept(), Socket(LOOPBACK, backend))
                accepted.incrementAndGet()
                links += link
                run("requests") { forward(link, link.client, link.target) }
                run("answers") { forward(link, link.target, link.client) }
            }
        }
    }

    /** The connections stay open, but no byte arrives any more, as after a restart of a router. New connections work. */
    fun cutSilently() = links.toList().forEach { it.isDead = true }

    private fun forward(link: Link, from: Socket, to: Socket) {
        val buffer = ByteArray(16 * 1024)
        while (true) {
            val size = from.getInputStream().read(buffer)
            if (size < 0) break
            if (!link.isDead) to.getOutputStream().write(buffer, 0, size)
        }
        if (!link.isDead) to.close()
    }

    private fun run(name: String, block: () -> Unit) = thread(name = "tcp-relay-$name", isDaemon = true) {
        try {
            block()
        } catch (_: IOException) {
            // The end of the connection.
        }
    }

    override fun close() {
        server.close()
        links.toList().forEach {
            it.client.close()
            it.target.close()
        }
    }
}
