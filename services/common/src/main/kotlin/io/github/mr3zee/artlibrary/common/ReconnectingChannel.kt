package io.github.mr3zee.artlibrary.common

import io.grpc.CallOptions
import io.grpc.ClientCall
import io.grpc.ConnectivityState
import io.grpc.ForwardingChannelBuilder2
import io.grpc.ManagedChannel
import io.grpc.ManagedChannelBuilder
import io.grpc.MethodDescriptor
import java.util.concurrent.TimeUnit

/**
 * Connects again at once when a call finds a broken connection.
 *
 * Without it, grpc-java waits longer after each failed connection, up to 2 minutes. All calls in this time fail, also
 * when the server is back.
 */
internal class ReconnectingChannel(private val channel: ManagedChannel) : ManagedChannel() {
    override fun <Request, Response> newCall(
        method: MethodDescriptor<Request, Response>,
        options: CallOptions,
    ): ClientCall<Request, Response> {
        if (channel.getState(false) == ConnectivityState.TRANSIENT_FAILURE) channel.resetConnectBackoff()
        return channel.newCall(method, options)
    }

    override fun authority(): String = channel.authority()
    override fun getState(requestConnection: Boolean): ConnectivityState = channel.getState(requestConnection)
    override fun notifyWhenStateChanged(source: ConnectivityState, callback: Runnable) =
        channel.notifyWhenStateChanged(source, callback)

    override fun resetConnectBackoff() = channel.resetConnectBackoff()
    override fun enterIdle() = channel.enterIdle()
    override fun shutdown(): ManagedChannel = apply { channel.shutdown() }
    override fun shutdownNow(): ManagedChannel = apply { channel.shutdownNow() }
    override fun isShutdown(): Boolean = channel.isShutdown
    override fun isTerminated(): Boolean = channel.isTerminated
    override fun awaitTermination(timeout: Long, unit: TimeUnit): Boolean = channel.awaitTermination(timeout, unit)
}

internal class ReconnectingChannelBuilder(private val builder: ManagedChannelBuilder<*>) :
    ForwardingChannelBuilder2<ReconnectingChannelBuilder>() {
    override fun delegate(): ManagedChannelBuilder<*> = builder
    override fun build(): ManagedChannel = ReconnectingChannel(super.build())
}
