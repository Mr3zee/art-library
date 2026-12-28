package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.domain.BookLimits

private const val MEGABYTE = 1024 * 1024

/**
 * Why a picture of the user can't go on a card.
 *
 * @property canRetry the same picture can work later
 */
internal class PictureProblem(val message: Message, val canRetry: Boolean)

/** Checks a picture before the upload. Returns `null` for a picture that can go to the server. */
internal fun checkPicture(content: ByteArray, contentType: String): PictureProblem? = when {
    content.isEmpty() -> PictureProblem(ClientMessages.catalogCoverEmpty(), canRetry = false)
    contentType !in BookLimits.COVER_CONTENT_TYPES -> PictureProblem(ClientMessages.catalogCoverNotAnImage(), canRetry = false)
    content.size > BookLimits.COVER_MAX_BYTES -> PictureProblem(tooLarge(content, BookLimits.COVER_MAX_MEGABYTES), canRetry = false)
    else -> null
}

/** Why the server didn't take the picture [content]. The key of a picture comes from its bytes, so a second upload can't store it twice. */
internal fun GatewayException.toPictureProblem(content: ByteArray): PictureProblem {
    val error = error ?: return PictureProblem(ClientMessages.catalogCoverFailed(), canRetry = true)
    val reason = error.reason ?: when (error.code) {
        ApiErrorCode.PAYLOAD_TOO_LARGE -> ApiErrorReason.COVER_TOO_LARGE
        ApiErrorCode.UNSUPPORTED_MEDIA_TYPE -> ApiErrorReason.COVER_WRONG_TYPE
        ApiErrorCode.INVALID_COVER -> ApiErrorReason.COVER_NOT_READABLE
        ApiErrorCode.TOO_MANY_REQUESTS -> ApiErrorReason.COVERS_IN_WORK
        // The file didn't arrive completely, or not in time.
        ApiErrorCode.BAD_REQUEST -> ApiErrorReason.COVER_INCOMPLETE
        else -> null
    }
    val message = if (reason == ApiErrorReason.COVER_TOO_LARGE) {
        tooLarge(content, error.values?.max ?: BookLimits.COVER_MAX_MEGABYTES)
    } else {
        error.copy(reason = reason).toMessage()
    }
    return PictureProblem(message, canRetry = reason !in WRONG_FILES)
}

/** Another try can't help. The user needs another file. */
private val WRONG_FILES = setOf(
    ApiErrorReason.COVER_EMPTY, ApiErrorReason.COVER_WRONG_TYPE, ApiErrorReason.COVER_NOT_READABLE, ApiErrorReason.COVER_TOO_LARGE,
    ApiErrorReason.COVER_TOO_NARROW, ApiErrorReason.COVER_ANIMATED, ApiErrorReason.COVER_TOO_MANY_PIXELS, ApiErrorReason.COVER_TOO_MANY_SCANS,
)

/** The size goes up to the next megabyte, so that it is never the same number as the limit. */
private fun tooLarge(content: ByteArray, max: Int): Message = ClientMessages.catalogCoverTooLarge(max = max, size = (content.size + MEGABYTE - 1) / MEGABYTE)
