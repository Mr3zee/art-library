package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.domain.BookLimits
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

private const val MEGABYTE = 1024 * 1024

class PicturesTest {
    /** P-273: a refused picture gets one sentence for each reason. */
    @Test
    fun eachReasonHasItsOwnSentence() {
        val expected = mapOf(
            ApiErrorReason.COVERS_OF_THE_DAY to (ClientMessages.catalogTooManyCovers(7) to true),
            ApiErrorReason.COVERS_TOO_FAST to (ClientMessages.catalogCoverPause() to true),
            ApiErrorReason.COVERS_IN_WORK to (ClientMessages.catalogCoverBusy() to true),
            ApiErrorReason.COVER_EMPTY to (ClientMessages.catalogCoverEmpty() to false),
            ApiErrorReason.COVER_INCOMPLETE to (ClientMessages.catalogCoverFailed() to true),
            ApiErrorReason.COVER_WRONG_TYPE to (ClientMessages.catalogCoverNotAnImage() to false),
            ApiErrorReason.COVER_NOT_READABLE to (ClientMessages.catalogCoverNotReadable() to false),
            ApiErrorReason.COVER_TOO_LARGE to (ClientMessages.catalogCoverTooLarge(max = 7, size = 31) to false),
            ApiErrorReason.COVER_TOO_NARROW to (ClientMessages.catalogCoverTooNarrow(7) to false),
            ApiErrorReason.COVER_ANIMATED to (ClientMessages.catalogCoverAnimated() to false),
            ApiErrorReason.COVER_TOO_MANY_PIXELS to (ClientMessages.catalogCoverTooManyPixels(7) to false),
            ApiErrorReason.COVER_TOO_MANY_SCANS to (ClientMessages.catalogCoverTooManyScans() to false),
        )
        assertEquals(ApiErrorReason.entries.filter { it.name.startsWith("COVER") }.toSet(), expected.keys)
        assertEquals(expected.size, expected.values.map { (message) -> message.id }.distinct().size)
        for ((reason, sentence) in expected) {
            assertEquals(sentence, problem(ApiErrorCode.INVALID_COVER, reason, ApiErrorValues(max = 7), size = 31 * MEGABYTE), "$reason")
        }
    }

    /** For example, a proxy in front of the server refuses the file. */
    @Test
    fun anAnswerWithoutAReasonHasTheSentenceOfItsCode() {
        val expected = mapOf(
            ApiErrorCode.PAYLOAD_TOO_LARGE to (ClientMessages.catalogCoverTooLarge(max = 2, size = 1) to false),
            ApiErrorCode.UNSUPPORTED_MEDIA_TYPE to (ClientMessages.catalogCoverNotAnImage() to false),
            ApiErrorCode.INVALID_COVER to (ClientMessages.catalogCoverNotReadable() to false),
            ApiErrorCode.TOO_MANY_REQUESTS to (ClientMessages.catalogCoverBusy() to true),
            ApiErrorCode.BAD_REQUEST to (ClientMessages.catalogCoverFailed() to true),
            ApiErrorCode.UNAUTHENTICATED to (ClientMessages.problemSignedOut() to true),
            ApiErrorCode.SERVICE_UNAVAILABLE to (ClientMessages.problemUnavailable() to true),
        )
        for ((code, sentence) in expected) assertEquals(sentence, problem(code, null, null, size = 1), "$code")
        assertEquals(ClientMessages.catalogCoverFailed(), noConnection.toPictureProblem(ByteArray(1)).message)
    }

    @Test
    fun aPictureOverTheLimitNeverHasTheNumberOfTheLimit() {
        assertNull(checkPicture(ByteArray(BookLimits.COVER_MAX_BYTES), "image/png"))
        assertEquals(ClientMessages.catalogCoverTooLarge(max = 2, size = 3), checkPicture(ByteArray(BookLimits.COVER_MAX_BYTES + 1), "image/png")?.message)
        assertEquals(ClientMessages.catalogCoverTooLarge(max = 2, size = 31), checkPicture(ByteArray(31 * MEGABYTE), "image/png")?.message)
    }

    private fun problem(code: ApiErrorCode, reason: ApiErrorReason?, values: ApiErrorValues?, size: Int): Pair<Message, Boolean> =
        GatewayException(code.name, 400, ApiError(code, code.name, reason, values)).toPictureProblem(ByteArray(size)).let { it.message to it.canRetry }
}
