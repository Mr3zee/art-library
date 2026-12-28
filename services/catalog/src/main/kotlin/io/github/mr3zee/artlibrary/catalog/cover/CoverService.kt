package io.github.mr3zee.artlibrary.catalog.cover

import io.github.mr3zee.artlibrary.catalog.core.CatalogException
import io.github.mr3zee.artlibrary.catalog.core.CatalogException.Kind
import io.github.mr3zee.artlibrary.catalog.core.Cover
import io.github.mr3zee.artlibrary.catalog.core.checkAccount
import io.github.mr3zee.artlibrary.catalog.core.invalid
import io.github.mr3zee.artlibrary.catalog.core.notFound
import io.github.mr3zee.artlibrary.catalog.storage.CoverFiles
import io.github.mr3zee.artlibrary.catalog.storage.CoverRepository
import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.domain.BookLimits
import org.slf4j.LoggerFactory
import java.nio.channels.FileChannel
import java.security.MessageDigest
import java.util.HexFormat
import kotlin.coroutines.cancellation.CancellationException
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

/** The covers of the catalog. `catalog.proto` has the rules of each function. */
internal class CoverService(
    private val covers: CoverRepository,
    private val files: CoverFiles,
    private val converter: CoverConverter,
    private val variants: CoverVariants,
) {
    suspend fun find(key: String): Cover? = if (KEY.matches(key)) covers.find(key) else null

    suspend fun upload(accountId: String, content: ByteArray, contentType: String): Cover {
        checkAccount(accountId)
        if (contentType !in BookLimits.COVER_CONTENT_TYPES) invalid("A cover is a JPEG, PNG, or WebP image.", RefusalReason.COVER_WRONG_TYPE)
        if (content.isEmpty()) invalid("The cover is empty.", RefusalReason.COVER_EMPTY)
        if (content.size > BookLimits.COVER_MAX_BYTES) {
            invalid("The cover is larger than 2 MiB.", Refusal(RefusalReason.COVER_TOO_LARGE, max = BookLimits.COVER_MAX_MEGABYTES))
        }
        val image = converter.convert(content, contentType, UPLOAD_TIME)
            ?: throw CatalogException(
                Kind.BUSY,
                "The service has too many covers to convert. Try again in a minute.",
                Refusal(RefusalReason.COVERS_IN_WORK),
            )
        return store(image, accountId)
    }

    /** The covers that the account uploaded, with the sizes of their files. A copy of a friend's cover is one of them. */
    suspend fun uploadedBy(accountId: String): List<Pair<String, Long>> {
        checkAccount(accountId)
        return covers.uploadedBy(accountId).mapNotNull { key -> files.sizeOf(key)?.let { key to it } }
    }

    /**
     * Stores a cover from a source. Returns `null` after each failure, and when [timeLimit] is over.
     *
     * @param inBackground lets all other conversions go first
     */
    suspend fun storeDownload(
        url: String,
        content: ByteArray,
        timeLimit: Duration,
        inBackground: Boolean = false,
    ): Cover? = try {
        // Some servers send a wrong content type.
        val contentType = detectContentType(content) ?: invalid("The type of the image isn't known.")
        val image = converter.convert(content, contentType, timeLimit, inBackground)
        if (image == null) log.warn("The service didn't convert a downloaded cover in time")
        image?.let { store(it, accountId = null) }
    } catch (e: CancellationException) {
        throw e
    } catch (e: CatalogException) {
        log.warn("A downloaded cover isn't valid: {}", e.message)
        log.debug("The address of this cover is {}", url)
        null
    } catch (e: Exception) {
        log.warn("Can't store a downloaded cover", e)
        null
    } catch (e: OutOfMemoryError) {
        log.warn("The memory is too small for a downloaded cover", e)
        null
    }

    private suspend fun store(image: CoverImage, accountId: String?): Cover {
        val hash = MessageDigest.getInstance("SHA-256").digest(image.content)
        val cover = Cover(
            key = HexFormat.of().formatHex(hash),
            contentType = image.contentType,
            width = image.width,
            height = image.height,
            dominantColors = image.dominantColors,
        )
        covers.store(cover, accountId) { files.writeNow(cover.key, image.content) }
        return cover
    }

    /** The caller closes the result. */
    suspend fun open(key: String, size: CoverSize): OpenCover {
        val cover = find(key) ?: notFound("This cover doesn't exist.")
        val maxSide = size.maxSide?.takeIf { it < maxOf(cover.width, cover.height) }
        if (maxSide != null) {
            val variant = variants.open(key, maxSide)
            if (variant != null) {
                return OpenCover(cover.contentType, shrunkSize(cover.width, cover.height, maxSide), false, variant)
            }
        }
        val file = files.open(key)
        if (file == null) {
            log.error("The database has a cover that the cover directory doesn't have. LOG_LEVEL=DEBUG shows its key.")
            log.debug("The missing cover is {}", key)
            notFound("This cover doesn't exist.")
        }
        return OpenCover(cover.contentType, ImageSize(cover.width, cover.height), isFallback = maxSide != null, file)
    }

    private companion object {
        private val log = LoggerFactory.getLogger(CoverService::class.java)

        /** The gateway waits 10 seconds for the call. */
        private val UPLOAD_TIME = 8.seconds
        private val KEY = Regex("[0-9a-f]{64}")
    }
}

/** @property isFallback the image is larger than the requested size */
internal class OpenCover(
    val contentType: String,
    val size: ImageSize,
    val isFallback: Boolean,
    val file: FileChannel,
) : AutoCloseable by file
