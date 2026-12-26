package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.common.NettyLeaks
import io.netty.buffer.PooledByteBufAllocator
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import io.grpc.netty.shaded.io.netty.buffer.PooledByteBufAllocator as GrpcAllocator

/** The rule itself: `NettyLeaks` must see a lost buffer of both copies of Netty. */
class NettyLeaksTest {
    @Test
    fun findsALostBuffer() {
        PooledByteBufAllocator.DEFAULT.directBuffer(100)
        GrpcAllocator.DEFAULT.directBuffer(100)
        PooledByteBufAllocator.DEFAULT.directBuffer(100).release()
        val leaks = NettyLeaks.findNow()
        assertEquals(2, leaks.size, "$leaks")
        for (leak in leaks) assertContains(leak, "NettyLeaksTest.findsALostBuffer")
        assertEquals(emptyList(), NettyLeaks.findNow())
    }
}
