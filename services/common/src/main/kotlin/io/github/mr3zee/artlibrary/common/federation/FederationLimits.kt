package io.github.mr3zee.artlibrary.common.federation

import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

internal const val FEDERATION_PACKAGE = "artlibrary.federation.v1"

/**
 * The limits of one call between instances.
 *
 * @property time the complete call at the caller, and also the call at the receiver
 * @property answerBytes all messages of the answer together, after the decompression
 * @property timeBetweenMessages the time of the caller for the next message after the first one, or `null` without this limit
 * @property memoryOf the memory of one message at the caller with its parsed objects, or `null` for bytes that aren't a message
 * @property answerMemory the result of [memoryOf] for all messages together
 * @property compressed the receiver compresses the answer when the caller accepts it
 */
internal data class CallLimits(
    val time: Duration,
    val answerBytes: Long,
    val answerMessages: Int,
    val timeBetweenMessages: Duration? = null,
    val compressed: Boolean = false,
    val answerMemory: Long = Long.MAX_VALUE,
    val memoryOf: (message: ByteArray) -> Long? = { it.size.toLong() },
)

/**
 * The limits for a connection from the reverse proxy.
 *
 * @property idle the time without a call
 * @property age the time after which a connection gets no new calls
 * @property grace the time for the open calls after [age]. It is longer than each call.
 */
internal data class ConnectionLimits(val idle: Duration, val age: Duration, val grace: Duration)

/** The kinds of calls between instances that wait for other work of the receiver. */
enum class CallKind(private val method: String) {
    /** A request, a confirmation, or an end. */
    MESSAGE("$FEDERATION_PACKAGE.FriendshipService/ConfirmFriendship"),
    LIBRARY(FederationLimits.READ_LIBRARY),
    COVER(FederationLimits.READ_COVER);

    /** After this time without a message of the answer, the caller gives up. */
    val patience: Duration get() = FederationLimits.of(method).let { minOf(it.time, it.timeBetweenMessages ?: it.time) }
}

/** The limits of `artlibrary.federation.v1`. The contract has the same numbers. */
internal object FederationLimits {
    const val REQUEST_HEADER_BYTES = 8 * 1024

    /**
     * The limit of the transport for headers. Far above it, grpc-java closes the complete connection, also for the calls of
     * other instances behind the same proxy. Between the two limits, only the call ends.
     */
    const val TRANSPORT_HEADER_BYTES = 32 * 1024
    const val REQUEST_BYTES = 64 * 1024
    const val ANSWER_MESSAGE_BYTES = 1024 * 1024
    const val PAGE_BYTES = 1024L * 1024

    /** More than [memoryOfLibraryAnswer] gives for the largest page that an honest instance sends, see [PageMemory]. A usual page of 500 books needs about 3 MiB. */
    const val PAGE_MEMORY = 14L * 1024 * 1024
    const val COVER_BYTES = 8 * 1024 * 1024
    const val CALLS_PER_CONNECTION = 32
    const val READ_LIBRARY = "$FEDERATION_PACKAGE.SharedLibraryService/ReadSharedLibrary"
    const val READ_COVER = "$FEDERATION_PACKAGE.SharedLibraryService/ReadSharedCover"

    val CONNECTION = ConnectionLimits(idle = 5.minutes, age = 30.minutes, grace = 1.minutes)
    val UNCHECKED = UncheckedLimits(5.seconds, calls = 256)

    private val library = CallLimits(
        time = 30.seconds,
        answerBytes = PAGE_BYTES,
        answerMessages = 64,
        timeBetweenMessages = 10.seconds,
        compressed = true,
        answerMemory = PAGE_MEMORY,
        memoryOf = ::memoryOfLibraryAnswer,
    )

    /** The messages have some bytes in addition to the image. */
    private val cover = CallLimits(15.seconds, answerBytes = COVER_BYTES + 64L * 1024, answerMessages = 1_024)
    private val other = CallLimits(10.seconds, answerBytes = ANSWER_MESSAGE_BYTES.toLong(), answerMessages = 1)

    /** [method] is the full name, for example `artlibrary.federation.v1.InstanceService/GetCapabilities`. */
    fun of(method: String): CallLimits = when (method) {
        READ_LIBRARY -> library
        READ_COVER -> cover
        else -> other
    }
}
