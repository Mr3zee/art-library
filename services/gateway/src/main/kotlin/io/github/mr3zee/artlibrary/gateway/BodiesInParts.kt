package io.github.mr3zee.artlibrary.gateway

import io.ktor.http.ContentType
import io.ktor.http.Headers
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.OutgoingContent
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.call
import io.ktor.server.response.ApplicationSendPipeline
import io.ktor.utils.io.ByteChannel
import io.ktor.utils.io.ByteReadChannel
import io.ktor.utils.io.ByteWriteChannel
import io.ktor.utils.io.readBuffer
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.supervisorScope
import kotlinx.coroutines.withContext
import kotlinx.io.readByteArray

/**
 * The largest body in bytes that is complete before its answer starts. Ktor puts a body with a known length up to this one into one buffer. A larger body goes to
 * the browser while it arrives.
 */
internal const val LARGEST_COMPLETE_BODY = 65_536L

/**
 * Protects all answers whose body arrives in parts: a cover, a file of the web app, a library, an export.
 *
 * - **A small body is complete before the answer starts.** Ktor 3.6.3 makes the buffer for it first and then waits for the parts. When a part
 *   fails or the browser leaves, it never releases the buffer (D-LEAK-1). A complete body needs no such buffer.
 *   A route that wants to answer such a failure with an error reads the body itself, as the cover of a friend does (P-197).
 * - **A larger body that fails closes the connection** before Ktor sees the failure. Ktor sometimes ends such an answer like a complete one.
 */
internal fun Application.protectBodiesInParts() = sendPipeline.intercept(ApplicationSendPipeline.After) { message ->
    val content = message as? OutgoingContent ?: return@intercept
    val body = content.body()
    val length = content.contentLength
    when {
        body !is OutgoingContent.WriteChannelContent && body !is OutgoingContent.ReadChannelContent -> {}
        length != null && length in 1..LARGEST_COMPLETE_BODY -> {
            val bytes = try {
                body.readCompletely(length)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                // The browser gets the status and the length, and then the end of the connection. So it knows that the body is missing.
                proceedWith(Complete(content, ByteArray(0)))
                call.closeConnection(sendsWritten = true)
                throw e
            }
            proceedWith(Complete(content, bytes))
        }
        body is OutgoingContent.WriteChannelContent -> proceedWith(ClosingContent(content, body, call))
    }
}

private tailrec fun OutgoingContent.body(): OutgoingContent = if (this is OutgoingContent.ContentWrapper) delegate().body() else this

private suspend fun OutgoingContent.readCompletely(length: Long): ByteArray {
    val bytes = when (this) {
        is OutgoingContent.WriteChannelContent -> collect(length + 1)
        is OutgoingContent.ReadChannelContent -> readFrom().readAtMost(length + 1)
        else -> error("The answer has no body in parts.")
    }
    check(bytes.size.toLong() == length) { "The body of the answer doesn't have its $length bytes." }
    return bytes
}

/** Throws the exception of the writer itself, because `StatusPages` looks at its type. */
private suspend fun OutgoingContent.WriteChannelContent.collect(max: Long): ByteArray = supervisorScope {
    val channel = ByteChannel()
    val writer = async {
        try {
            writeTo(channel)
        } finally {
            withContext(NonCancellable) { channel.flushAndClose() }
        }
    }
    val bytes = channel.readAtMost(max)
    writer.await()
    bytes
}

/** Closes the channel after the last byte, so a writer with more bytes fails. */
private suspend fun ByteReadChannel.readAtMost(max: Long): ByteArray = try {
    readBuffer(max).readByteArray()
} finally {
    cancel(null)
}

/** An answer with the head of [original]. */
private class Complete(private val original: OutgoingContent, private val bytes: ByteArray) : OutgoingContent.ByteArrayContent() {
    override val status: HttpStatusCode? get() = original.status
    override val contentType: ContentType? get() = original.contentType
    override val contentLength: Long? get() = original.contentLength
    override val headers: Headers get() = original.headers
    override fun bytes(): ByteArray = bytes
}

private class ClosingContent(
    private val original: OutgoingContent, private val body: WriteChannelContent, private val call: ApplicationCall,
) : OutgoingContent.WriteChannelContent() {
    override val status: HttpStatusCode? get() = original.status
    override val contentType: ContentType? get() = original.contentType
    override val contentLength: Long? get() = original.contentLength
    override val headers: Headers get() = original.headers

    override suspend fun writeTo(channel: ByteWriteChannel) = try {
        body.writeTo(channel)
    } catch (e: Throwable) {
        call.closeConnection()
        throw e
    }
}
