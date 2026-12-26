package io.github.mr3zee.artlibrary.common

import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.AppenderBase
import io.netty.buffer.UnpooledByteBufAllocator
import io.netty.util.ResourceLeakDetector
import java.lang.ref.PhantomReference
import java.lang.ref.ReferenceQueue
import java.util.concurrent.ConcurrentLinkedQueue
import org.junit.jupiter.api.extension.AfterAllCallback
import org.junit.jupiter.api.extension.BeforeAllCallback
import org.junit.jupiter.api.extension.ExtensionContext
import org.slf4j.LoggerFactory
import io.grpc.netty.shaded.io.netty.buffer.UnpooledByteBufAllocator as GrpcAllocator
import io.grpc.netty.shaded.io.netty.util.ResourceLeakDetector as GrpcLeakDetector

/**
 * Fails a test class that leaves a buffer of Netty without a release. The memory of such a buffer never comes back.
 *
 * Netty finds a lost buffer only after a garbage collection, and reports it with the next new buffer. Without this extension, the report
 * comes during a later test. JUnit loads the extension for each test class, and `artlibrary.service` sets the level of the detectors. In the tests that
 * measure time, the detectors are off.
 */
class NettyLeaks : BeforeAllCallback, AfterAllCallback {
    override fun beforeAll(context: ExtensionContext) = reports.clear()

    override fun afterAll(context: ExtensionContext) {
        if (detectors.isEmpty()) return
        val leaks = findNow()
        if (leaks.isNotEmpty()) throw AssertionError("${context.displayName} left ${leaks.size} buffers of Netty without a release:\n${leaks.joinToString("\n")}")
    }

    companion object {
        private val reports = ConcurrentLinkedQueue<String>()

        /** Netty of the HTTP server, which only some modules have, and the copy of it inside gRPC. */
        private val detectors: List<Detector> = listOfNotNull(
            if (hasNetty()) HttpNetty.takeIf { ResourceLeakDetector.getLevel() == ResourceLeakDetector.Level.PARANOID } else null,
            GrpcNetty.takeIf { GrpcLeakDetector.getLevel() == GrpcLeakDetector.Level.PARANOID },
        ).onEach { it.listen() }

        private fun hasNetty(): Boolean = try {
            Class.forName("io.netty.util.ResourceLeakDetector")
            true
        } catch (_: ClassNotFoundException) {
            false
        }

        /** The reports since the last call. Netty reports the same place in the code only one time in each JVM. */
        fun findNow(): List<String> {
            collectGarbage()
            for (detector in detectors) detector.report()
            return generateSequence(reports::poll).toList()
        }

        /**
         * The JVM hands the lost objects of a collection to their queues later, in any order, but before the ones of the next collection. So the
         * second collection shows that all of the first one arrived. The third one is for the buffers that a lost object held.
         */
        private fun collectGarbage() = repeat(3) {
            val queue = ReferenceQueue<Any>()
            val lost = PhantomReference(Any(), queue)
            val end = System.nanoTime() + 10_000_000_000
            do {
                check(System.nanoTime() < end) { "The JVM collected no garbage in 10 seconds." }
                System.gc()
            } while (queue.remove(100) !== lost)
        }

        private fun Detector.listen() {
            val logger = LoggerFactory.getLogger(loggerName) as Logger
            logger.addAppender(object : AppenderBase<ILoggingEvent>() {
                override fun append(event: ILoggingEvent) {
                    if (event.formattedMessage.startsWith("LEAK:")) reports += event.formattedMessage
                }
            }.apply {
                context = logger.loggerContext
                start()
            })
        }
    }
}

private interface Detector {
    val loggerName: String

    /** Makes a buffer, because a detector reports only then. */
    fun report()
}

private object HttpNetty : Detector {
    override val loggerName: String = ResourceLeakDetector::class.java.name

    override fun report() {
        UnpooledByteBufAllocator.DEFAULT.directBuffer(1).release()
    }
}

private object GrpcNetty : Detector {
    override val loggerName: String = GrpcLeakDetector::class.java.name

    override fun report() {
        GrpcAllocator.DEFAULT.directBuffer(1).release()
    }
}
