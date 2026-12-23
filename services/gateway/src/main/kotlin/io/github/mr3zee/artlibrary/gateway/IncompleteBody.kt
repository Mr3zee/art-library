package io.github.mr3zee.artlibrary.gateway

import io.ktor.server.application.ApplicationCall
import io.ktor.util.AttributeKey
import io.netty.channel.ChannelHandlerContext
import io.netty.channel.ChannelInboundHandlerAdapter
import io.netty.handler.codec.http.LastHttpContent

private class Body(private val context: ChannelHandlerContext) {
    @Volatile
    var isComplete: Boolean = false

    fun closeConnection() {
        context.channel().close()
    }
}

private val bodyKey = AttributeKey<Body>("Body")

/**
 * True when the connection broke before the end of the body. Call it after the last read of the body.
 * The value is valid only for a request that has a body. For a request without a body, it is always true.
 */
internal val ApplicationCall.isBodyIncomplete: Boolean get() = attributes.getOrNull(bodyKey)?.isComplete == false

/**
 * Closes the connection also when a write waits for the browser. Ktor closes the connection of a failed response only after
 * this write.
 */
internal fun ApplicationCall.closeConnection() {
    attributes.getOrNull(bodyKey)?.closeConnection()
}

/**
 * Finds out if the body of a call arrived completely, see [isBodyIncomplete].
 *
 * Ktor ends the body without an error when the connection breaks. Netty sends [LastHttpContent] only after the bytes
 * of `Content-Length` or after the last chunk. Ktor passes each call and then its content to the handlers of
 * `channelPipelineConfig`, before the application can read the content.
 */
internal class BodyWatcher : ChannelInboundHandlerAdapter() {
    private var current: Body? = null

    override fun channelRead(context: ChannelHandlerContext, message: Any) {
        when (message) {
            is ApplicationCall -> current = Body(context).also { message.attributes.put(bodyKey, it) }
            is LastHttpContent -> current?.isComplete = true
        }
        context.fireChannelRead(message)
    }
}
