package io.github.mr3zee.artlibrary.catalog.cover

import io.github.mr3zee.artlibrary.catalog.core.SingleFlight
import io.github.mr3zee.artlibrary.catalog.storage.CoverFiles
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import org.slf4j.LoggerFactory
import java.nio.channels.FileChannel
import kotlin.coroutines.cancellation.CancellationException
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

/** @property maxSide the longest side in pixels, or `null` for the stored image */
internal enum class CoverSize(val maxSide: Int?) { SMALL(256), MEDIUM(768), LARGE(null) }

/** The names of all files of a cover. The stored image is first, because [CoverVariants] looks for it. */
internal fun coverFileNames(key: String): List<String> = listOf(key) + CoverSize.entries.mapNotNull { it.maxSide }.map { variantName(key, it) }

private fun variantName(key: String, maxSide: Int) = "$key-$maxSide"

/** The smaller versions of the stored covers. The first request makes a version, and its file stays. */
internal class CoverVariants(
    private val files: CoverFiles,
    private val converter: CoverConverter,
    scope: CoroutineScope,
    /** The gateway waits 10 seconds for the first message. */
    private val timeLimit: Duration = 8.seconds,
    private val shrink: (ByteArray, Int) -> ByteArray = ::shrinkCover,
) {
    private val running = SingleFlight<String, Boolean>(scope)

    /** Lets one version at a time into the queue of [converter], so many requests for versions don't delay an upload. */
    private val turn = Mutex()

    /** Returns `null` when the service can't make the version. The caller closes the result. */
    suspend fun open(key: String, maxSide: Int): FileChannel? {
        val name = variantName(key, maxSide)
        files.open(name)?.let { return it }
        return if (running.run(name) { make(name, key, maxSide) }) files.open(name) else null
    }

    private suspend fun make(name: String, key: String, maxSide: Int): Boolean = try {
        // Another call can finish the file before this one starts.
        if (files.exists(name)) {
            true
        } else {
            // Reads the file when it is the turn of this cover, so the covers that wait need no memory.
            val content = withTimeoutOrNull(timeLimit) {
                turn.withLock { converter.run(timeLimit) { shrink(files.read(key), maxSide) } }
            }
            if (content == null) log.warn("The service didn't make a cover with {} pixels in time", maxSide)
            if (content != null) files.write(name, content)
            // A deletion of the cover can have removed the files before this one was there.
            val hasCover = files.exists(key)
            if (!hasCover) files.delete(name)
            content != null && hasCover
        }
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        log.warn("Can't make a cover with {} pixels", maxSide, e)
        log.debug("The name of this cover is {}", name)
        false
    } catch (e: OutOfMemoryError) {
        log.warn("The memory is too small for a cover with {} pixels", maxSide, e)
        false
    }

    private companion object {
        private val log = LoggerFactory.getLogger(CoverVariants::class.java)
    }
}
