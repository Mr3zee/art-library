package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.LOOPBACK
import java.io.DataInputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.nio.ByteBuffer
import java.util.Collections
import kotlin.concurrent.thread

/** @property type 0 for data, 1 for headers, 3 for a reset */
internal class Frame(val type: Int, val flags: Int, val stream: Int, val payload: ByteArray) {
    fun with(payload: ByteArray = this.payload, flags: Int = this.flags) = Frame(type, flags, stream, payload)

    fun toByteArray(): ByteArray = ByteBuffer.allocate(9 + payload.size)
        .put((payload.size shr 16).toByte()).putShort(payload.size.toShort())
        .put(type.toByte()).put(flags.toByte()).putInt(stream).put(payload).array()

    companion object {
        const val DATA = 0
        const val HEADERS = 1

        fun read(input: DataInputStream): Frame {
            val length = input.readUnsignedByte() shl 16 or input.readUnsignedShort()
            val type = input.readUnsignedByte()
            val flags = input.readUnsignedByte()
            val stream = input.readInt()
            return Frame(type, flags, stream, input.readNBytes(length))
        }
    }
}

/** Forwards the frames of HTTP/2 without TLS to [backend] and changes them. An empty list removes a frame. */
internal class FrameProxy(
    private val backend: Int,
    private val changeRequest: (Frame) -> List<Frame> = { listOf(it) },
    private val changeAnswer: (Frame) -> List<Frame> = { listOf(it) },
) : AutoCloseable {
    private val server = ServerSocket(0, 50, InetAddress.getByName(LOOPBACK))
    private val sockets: MutableList<Socket> = Collections.synchronizedList(mutableListOf())
    val port: Int get() = server.localPort

    init {
        run("accept") {
            while (true) {
                val client = server.accept().also(sockets::add)
                val target = Socket(LOOPBACK, backend).also(sockets::add)
                run("requests") {
                    val input = client.getInputStream()
                    target.getOutputStream().write(input.readNBytes(PREFACE_BYTES))
                    forward(input, target.getOutputStream(), changeRequest)
                }
                run("answers") { forward(target.getInputStream(), client.getOutputStream(), changeAnswer) }
            }
        }
    }

    private fun run(name: String, block: () -> Unit) = thread(name = "frame-proxy-$name", isDaemon = true) {
        try {
            block()
        } catch (_: IOException) {
            // The end of the connection.
        }
    }

    private fun forward(input: InputStream, output: OutputStream, change: (Frame) -> List<Frame>) {
        val frames = DataInputStream(input.buffered())
        while (true) {
            for (frame in change(Frame.read(frames))) output.write(frame.toByteArray())
            output.flush()
        }
    }

    override fun close() {
        server.close()
        sockets.toList().forEach(Socket::close)
    }

    private companion object {
        const val PREFACE_BYTES = 24
    }
}
