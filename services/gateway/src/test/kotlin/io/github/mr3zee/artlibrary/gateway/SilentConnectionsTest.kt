package io.github.mr3zee.artlibrary.gateway

import io.netty.buffer.Unpooled
import io.netty.channel.embedded.EmbeddedChannel
import java.util.concurrent.TimeUnit.SECONDS
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds

/** Uses the virtual clock of [EmbeddedChannel]. `StalledRequestTest` has the behavior on a real connection. */
class SilentConnectionsTest {
    private val channel = EmbeddedChannel().apply {
        freezeTime()
        pipeline().addFirst(SilentConnections(75.seconds))
    }

    private fun pass(seconds: Long) {
        channel.advanceTimeBy(seconds, SECONDS)
        channel.runScheduledPendingTasks()
    }

    private fun byte() = Unpooled.wrappedBuffer(byteArrayOf(1))

    @Test
    fun closesSilentConnection() {
        pass(74)
        assertTrue(channel.isOpen)
        pass(1)
        assertFalse(channel.isOpen)
    }

    // The client sends nothing during a download, and the gateway sends nothing during an upload.
    @Test
    fun keepsConnectionWithTrafficInOneDirection() {
        repeat(10) {
            pass(70)
            channel.writeOutbound(byte())
            assertTrue(channel.isOpen)
        }
        repeat(10) {
            pass(70)
            channel.writeInbound(byte())
            assertTrue(channel.isOpen)
        }
        pass(75)
        assertFalse(channel.isOpen)
    }
}
