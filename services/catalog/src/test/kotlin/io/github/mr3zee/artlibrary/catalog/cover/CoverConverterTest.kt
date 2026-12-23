package io.github.mr3zee.artlibrary.catalog.cover

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes

class CoverConverterTest {
    @Test
    fun doesNotWaitForASlowConversion() = runBlocking {
        val started = CopyOnWriteArrayList<String>()
        val slow = CountDownLatch(1)
        val converter = CoverConverter(CoroutineScope(SupervisorJob() + Dispatchers.Default)) { _, type ->
            started += type
            if (type == "slow") slow.await()
            CoverImage(ByteArray(0), type, 1, 1, emptyList())
        }
        assertNull(converter.convert(ByteArray(0), "slow", 200.milliseconds))
        // The slow conversion still runs, so this one doesn't start.
        assertNull(converter.convert(ByteArray(0), "waiting", 200.milliseconds))
        slow.countDown()
        assertNotNull(converter.convert(ByteArray(0), "next", 1.minutes))
        assertEquals(listOf("slow", "next"), started)
    }

    @Test
    fun conversionInBackgroundLetsOthersGoFirst() = runBlocking {
        val started = CopyOnWriteArrayList<String>()
        val slow = CountDownLatch(1)
        val converter = CoverConverter(CoroutineScope(SupervisorJob() + Dispatchers.Default)) { _, type ->
            started += type
            if (type == "slow") slow.await()
            CoverImage(ByteArray(0), type, 1, 1, emptyList())
        }
        suspend fun convert(type: String, inBackground: Boolean = false) =
            assertNotNull(converter.convert(ByteArray(0), type, if (inBackground) 100.milliseconds else 1.minutes, inBackground))

        val conversions = mutableListOf(async { convert("slow") })
        while (started.isEmpty()) delay(10)
        conversions += async { convert("background", inBackground = true) }
        delay(200)
        conversions += async { convert("upload") }
        delay(200)
        slow.countDown()
        conversions.awaitAll()
        assertEquals(listOf("slow", "upload", "background"), started.toList())
    }
}
