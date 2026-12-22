package io.github.mr3zee.artlibrary.common.federation

import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

internal const val FEDERATION_PACKAGE = "artlibrary.federation.v1"

/**
 * The limits of one call between instances.
 *
 * @property time the complete call at the caller, and also the call at the receiver
 * @property answerBytes all messages of the answer together, after the decompression
 * @property compressed the receiver compresses the answer when the caller accepts it
 */
internal data class CallLimits(
    val time: Duration,
    val answerBytes: Long,
    val answerMessages: Int,
    val compressed: Boolean = false,
)

/** The limits of `artlibrary.federation.v1`. The contract has the same numbers. */
internal object FederationLimits {
    const val REQUEST_HEADER_BYTES = 8 * 1024
    const val REQUEST_BYTES = 64 * 1024
    const val ANSWER_MESSAGE_BYTES = 1024 * 1024
    const val COVER_BYTES = 8 * 1024 * 1024
    const val CALLS_PER_CONNECTION = 32

    private val library =
        CallLimits(30.seconds, answerBytes = 64L * 1024 * 1024, answerMessages = 4_096, compressed = true)

    /** The messages have some bytes in addition to the image. */
    private val cover = CallLimits(15.seconds, answerBytes = COVER_BYTES + 64L * 1024, answerMessages = 1_024)
    private val other = CallLimits(10.seconds, answerBytes = ANSWER_MESSAGE_BYTES.toLong(), answerMessages = 1)

    /** [method] is the full name, for example `artlibrary.federation.v1.InstanceService/GetCapabilities`. */
    fun of(method: String): CallLimits = when (method) {
        "$FEDERATION_PACKAGE.SharedLibraryService/ReadSharedLibrary" -> library
        "$FEDERATION_PACKAGE.SharedLibraryService/ReadSharedCover" -> cover
        else -> other
    }
}
