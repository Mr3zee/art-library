package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Context
import io.grpc.Metadata
import io.grpc.ServerStreamTracer
import io.grpc.Status

/**
 * Ends a stream at once and drops the messages that the peer didn't read. A server call of grpc-java can only close after
 * these messages.
 *
 * grpc-java resets a stream when the context of the call is canceled with `DEADLINE_EXCEEDED`. This tracer puts an own
 * context around the one of the call, so the server can cancel it.
 */
internal class StreamReset private constructor(private val context: Context.CancellableContext) {
    fun run() {
        context.cancel(Status.DEADLINE_EXCEEDED.asException())
    }

    object Factory : ServerStreamTracer.Factory() {
        override fun newServerStreamTracer(fullMethodName: String, headers: Metadata) = object : ServerStreamTracer() {
            private var context: Context.CancellableContext? = null

            override fun filterContext(context: Context): Context {
                val own = context.withCancellation()
                this.context = own
                return own.withValue(KEY, StreamReset(own))
            }

            override fun streamClosed(status: Status) {
                context?.cancel(null)
            }
        }
    }

    companion object {
        private val KEY = Context.key<StreamReset>("federation-stream-reset")

        fun current(): StreamReset? = KEY.get()
    }
}
