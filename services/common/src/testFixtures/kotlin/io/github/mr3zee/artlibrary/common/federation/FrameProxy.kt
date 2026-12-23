package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.grpc.Metadata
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
class Frame(val type: Int, val flags: Int, val stream: Int, val payload: ByteArray) {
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

/**
 * Forwards the frames of HTTP/2 without TLS to [backend] and changes them. An empty list removes a frame, and an [IOException] ends the
 * connection.
 */
class FrameProxy(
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
        input.use {
            output.use {
                while (true) {
                    for (frame in change(Frame.read(frames))) output.write(frame.toByteArray())
                    output.flush()
                }
            }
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

/** The bytes of a client that ignores the limits which the server announces. */
object Http2 {
    fun preface(): ByteArray = "PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n".encodeToByteArray() + Frame(4, 0, 0, ByteArray(0)).toByteArray()

    /** The headers of a call, in one or more frames of at most 16 KiB. */
    fun request(stream: Int, method: String, headers: Metadata): ByteArray {
        val fields = listOf(
            ":method" to "POST", ":scheme" to "http", ":path" to "/$method", ":authority" to "b.example",
            "content-type" to "application/grpc", "te" to "trailers",
        ) + headers.keys().flatMap { name -> headers.getAll(Metadata.Key.of(name, Metadata.ASCII_STRING_MARSHALLER))!!.map { name to it } }
        val parts = fields.fold(ByteArray(0)) { all, (name, value) -> all + byteArrayOf(0) + hpackText(name) + hpackText(value) }
            .toList().chunked(16_384)
        return parts.foldIndexed(ByteArray(0)) { index, all, part ->
            val end = if (index == parts.lastIndex) 4 else 0
            all + Frame(if (index == 0) Frame.HEADERS else 9, end, stream, part.toByteArray()).toByteArray()
        }
    }

    /** A text without the Huffman code: the length with a prefix of 7 bits (RFC 7541, section 5.1), then the bytes. */
    private fun hpackText(text: String): ByteArray {
        val bytes = text.encodeToByteArray()
        if (bytes.size < 127) return byteArrayOf(bytes.size.toByte()) + bytes
        var rest = bytes.size - 127
        var length = byteArrayOf(127)
        while (rest >= 128) {
            length += (rest % 128 + 128).toByte()
            rest /= 128
        }
        return length + rest.toByte() + bytes
    }
}
