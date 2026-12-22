package io.github.mr3zee.artlibrary.catalog.cover

import io.github.mr3zee.artlibrary.catalog.core.CatalogException
import io.github.mr3zee.artlibrary.catalog.core.Cover
import io.github.mr3zee.artlibrary.catalog.core.invalid
import io.github.mr3zee.artlibrary.catalog.core.notFound
import io.github.mr3zee.artlibrary.catalog.storage.CoverFiles
import io.github.mr3zee.artlibrary.catalog.storage.CoverRepository
import io.github.mr3zee.artlibrary.domain.BookLimits
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.slf4j.LoggerFactory
import java.nio.channels.FileChannel
import java.security.MessageDigest
import java.util.HexFormat

/** The covers of the catalog. `catalog.proto` has the rules of each function. */
internal class CoverService(private val covers: CoverRepository, private val files: CoverFiles) {
    // An image with 40 megapixels needs up to 300 MB while the service converts it.
    private val conversion = Mutex()

    suspend fun find(key: String): Cover? = if (KEY.matches(key)) covers.find(key) else null

    suspend fun upload(content: ByteArray, contentType: String): Cover {
        if (contentType !in BookLimits.COVER_CONTENT_TYPES) invalid("A cover is a JPEG, PNG, or WebP image.")
        if (content.isEmpty()) invalid("The cover is empty.")
        if (content.size > BookLimits.COVER_MAX_BYTES) invalid("The cover is larger than 2 MiB.")
        return store(content, contentType)
    }

    /** Stores a cover from a source. Returns `null` when [content] isn't a valid cover. */
    suspend fun storeDownload(url: String, content: ByteArray): Cover? = try {
        // Some servers send a wrong content type.
        store(content, detectContentType(content) ?: invalid("The type of the image isn't known."))
    } catch (e: CatalogException) {
        log.warn("The cover {} isn't valid: {}", url, e.message)
        null
    }

    private suspend fun store(content: ByteArray, contentType: String): Cover {
        val image = conversion.withLock { withContext(Dispatchers.Default) { convertCover(content, contentType) } }
        val hash = MessageDigest.getInstance("SHA-256").digest(image.content)
        val cover = Cover(
            key = HexFormat.of().formatHex(hash),
            contentType = image.contentType,
            width = image.width,
            height = image.height,
            dominantColors = image.dominantColors,
        )
        files.write(cover.key, image.content)
        covers.store(cover)
        return cover
    }

    /** The caller closes the result. */
    suspend fun open(key: String): OpenCover {
        val cover = find(key) ?: notFound("This cover doesn't exist.")
        val file = files.open(key)
        if (file == null) {
            log.error("The database has the cover {}, but the cover directory doesn't", key)
            notFound("This cover doesn't exist.")
        }
        return OpenCover(cover.contentType, file)
    }

    private companion object {
        private val log = LoggerFactory.getLogger(CoverService::class.java)
        private val KEY = Regex("[0-9a-f]{64}")
    }
}

internal class OpenCover(val contentType: String, val file: FileChannel) : AutoCloseable by file
