package io.github.mr3zee.artlibrary.catalog.cover

import io.github.mr3zee.artlibrary.catalog.storage.CoverFiles
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.cancel
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.jupiter.api.io.TempDir
import java.nio.channels.Channels
import java.nio.channels.FileChannel
import java.nio.file.Path
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.atomic.AtomicInteger
import kotlin.io.path.name
import kotlin.io.path.walk
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes

class CoverVariantsTest {
    @TempDir
    lateinit var directory: Path

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val conversions = AtomicInteger()

    @AfterTest
    fun close() = scope.cancel()

    private suspend fun variants(
        timeLimit: Duration = 1.minutes,
        converter: CoverConverter = CoverConverter(scope),
        shrink: () -> Unit,
    ): CoverVariants {
        val files = CoverFiles.open(directory)
        files.write("key", "large".encodeToByteArray())
        return CoverVariants(files, converter, scope, timeLimit) { content, maxSide ->
            conversions.incrementAndGet()
            shrink()
            "${content.decodeToString()} $maxSide".encodeToByteArray()
        }
    }

    private fun fileNames() = directory.walk().map { it.name }.toSet()

    private fun FileChannel.text() = use { Channels.newInputStream(it).readAllBytes().decodeToString() }

    @Test
    fun simultaneousFirstRequestsConvertOnce() = runBlocking {
        val started = CountDownLatch(1)
        val canFinish = CountDownLatch(1)
        val variants = variants {
            started.countDown()
            canFinish.await()
        }
        val first = async(Dispatchers.IO) { variants.open("key", 256) }
        started.await()
        val others = List(8) { async(Dispatchers.IO) { variants.open("key", 256) } }
        // The calls get time to join the conversion. A call that is later finds the file.
        delay(200.milliseconds)
        canFinish.countDown()
        for (file in (others + first).awaitAll()) assertEquals("large 256", assertNotNull(file).text())
        assertEquals(1, conversions.get())

        assertEquals("large 768", assertNotNull(variants.open("key", 768)).text())
        assertEquals("large 256", assertNotNull(variants.open("key", 256)).text())
        assertEquals(2, conversions.get())
        assertEquals(setOf("key", "key-256", "key-768"), fileNames())
    }

    @Test
    fun failedConversionLeavesNoFile() = runBlocking {
        var failure: Throwable? = IllegalStateException("damaged")
        val variants = variants { failure?.let { throw it } }
        assertNull(variants.open("key", 256))
        failure = OutOfMemoryError()
        assertNull(variants.open("key", 256))
        assertEquals(setOf("key"), fileNames())

        failure = null
        assertNotNull(variants.open("key", 256)).close()
    }

    @Test
    fun givesUpAfterTheTimeLimit() = runBlocking {
        val canFinish = CountDownLatch(1)
        val variants = variants(200.milliseconds) { canFinish.await() }
        assertNull(variants.open("key", 256))
        assertEquals(setOf("key"), fileNames())

        canFinish.countDown()
        // On a slow computer, one more request can reach the time limit.
        val file = withTimeout(1.minutes) {
            var file = variants.open("key", 256)
            while (file == null) file = variants.open("key", 256)
            file
        }
        assertEquals("large 256", file.text())
        assertEquals(setOf("key", "key-256"), fileNames())
    }

    @Test
    fun uploadPassesWaitingRequests() = runBlocking {
        val order = CopyOnWriteArrayList<String>()
        val started = CountDownLatch(1)
        val canFinish = CountDownLatch(1)
        val converter = CoverConverter(scope)
        val variants = variants(converter = converter) {
            order += "smaller"
            started.countDown()
            canFinish.await()
            // An upload that starts late still passes most of the requests.
            Thread.sleep(50)
        }
        val requests = List(11) { async(Dispatchers.IO) { variants.open("key", 100 + it) } }
        started.await()
        delay(200.milliseconds)
        val upload = async(Dispatchers.IO) { converter.run(1.minutes) { order += "upload" } }
        delay(200.milliseconds)
        canFinish.countDown()
        upload.await()
        for (file in requests.awaitAll()) assertNotNull(file).close()
        assertEquals(12, order.size)
        assertTrue(order.indexOf("upload") <= 5, "$order")
    }

    @Test
    fun twoInstancesShareOneDirectory() = runBlocking {
        // Both conversions run before one of them writes the file.
        val bothRun = CyclicBarrier(2)
        val instances = List(2) { variants { bothRun.await() } }
        val files = instances.map { async(Dispatchers.IO) { it.open("key", 256) } }.awaitAll()
        for (file in files) assertEquals("large 256", assertNotNull(file).text())
        assertEquals(2, conversions.get())
        assertEquals(setOf("key", "key-256"), fileNames())
    }

    @Test
    fun conversionContinuesWithoutItsCaller() = runBlocking {
        val started = CountDownLatch(1)
        val canFinish = CountDownLatch(1)
        val variants = variants {
            started.countDown()
            canFinish.await()
        }
        val caller = async(Dispatchers.IO) { variants.open("key", 256) }
        started.await()
        caller.cancelAndJoin()
        canFinish.countDown()
        assertEquals("large 256", assertNotNull(variants.open("key", 256)).text())
        assertEquals(1, conversions.get())
    }
}
