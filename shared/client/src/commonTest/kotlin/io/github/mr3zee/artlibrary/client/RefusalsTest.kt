package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.domain.IsbnError
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.ValidationError
import io.github.mr3zee.artlibrary.domain.ValueName
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private const val SENTENCE = "A sentence of the server"

class RefusalsTest {
    /** The server can add its sentence to each refusal. The reader sees only a text of the catalog. */
    @Test
    fun noSentenceOfTheServerBecomesAMessage() {
        val allValues = listOf(null) + ValueName.entries.map { ApiErrorValues(it, 1, 2) }
        for (code in ApiErrorCode.entries) for (reason in listOf(null) + ApiErrorReason.entries) for (values in allValues) {
            assertIsOfTheCatalog(GatewayException(SENTENCE, 400, ApiError(code, SENTENCE, reason, values)).toProblem().message, "$code $reason $values")
        }
    }

    /** For example, a proxy in front of the server answers with a page of HTML. */
    @Test
    fun anAnswerWithoutACodeHasTheGeneralMessage() {
        for (status in listOf(null, 400, 404, 409, 429, 500, 502, 503)) {
            assertIsOfTheCatalog(GatewayException(SENTENCE, status).toProblem().message, "$status")
        }
        assertEquals(ClientMessages.problemInTrouble(), (null as ApiError?).toMessage())
        assertEquals(ClientMessages.problemInTrouble(), ApiError(ApiErrorCode.UNKNOWN, SENTENCE).toMessage())
    }

    /** The reader sees the limit of the server, also when the app knows another one. */
    @Test
    fun aLimitComesFromTheServer() {
        val code = ApiErrorCode.CRATE_FULL
        assertEquals(ClientMessages.refusalCrateFull(7), ApiError(code, SENTENCE, values = ApiErrorValues(max = 7)).toMessage())
        assertEquals(ClientMessages.refusalCrateFull(LibraryLimits.MAX_CRATE_ITEMS), ApiError(code, SENTENCE).toMessage())
        val cards = ApiError(ApiErrorCode.TOO_MANY_REQUESTS, SENTENCE, ApiErrorReason.RECORDS_OF_THE_DAY, ApiErrorValues(max = 7))
        assertEquals(ClientMessages.catalogTooManyCards(7), cards.toMessage())
    }

    @Test
    fun aReasonSaysMoreThanItsCode() {
        assertEquals(ClientMessages.refusalInLibrary(), ApiError(ApiErrorCode.ALREADY_IN_LIBRARY, SENTENCE).toMessage())
        assertEquals(ClientMessages.refusalInLibraryCrate(), ApiError(ApiErrorCode.ALREADY_IN_LIBRARY, SENTENCE, ApiErrorReason.ITEM_IN_CRATE).toMessage())
        val title = ApiErrorValues(ValueName.TITLE, max = 500)
        assertEquals(ClientMessages.valueTitleTooLong(500), ApiError(ApiErrorCode.BAD_REQUEST, SENTENCE, ApiErrorReason.TOO_LONG, title).toMessage())
    }

    @Test
    fun aRefusalOfATrayHasItsOwnMessage() {
        val changed = ApiError(ApiErrorCode.SHELF_CHANGED, SENTENCE, ApiErrorReason.WISHLIST_CHANGED).toMessage()
        val wrong = ApiError(ApiErrorCode.BAD_REQUEST, SENTENCE, ApiErrorReason.WRONG_TRAY).toMessage()
        assertEquals("client.refusal.wishlist-changed", changed.id)
        assertEquals("client.refusal.wrong-tray", wrong.id)
        // The shelf has another message with the same code.
        assertEquals(ClientMessages.refusalShelfOrder(), ApiError(ApiErrorCode.SHELF_CHANGED, SENTENCE).toMessage())
    }

    @Test
    fun aRefusalOfADeliveryHasItsOwnMessage() {
        fun idOf(code: ApiErrorCode) = ApiError(code, SENTENCE).toMessage().id
        assertEquals("client.refusal.delivery-changed", idOf(ApiErrorCode.DELIVERY_CHANGED))
        assertEquals("client.refusal.delivery-searching", idOf(ApiErrorCode.DELIVERY_SEARCHING))
        assertEquals(ClientMessages.refusalDeliveryFull(7), ApiError(ApiErrorCode.DELIVERY_FULL, SENTENCE, values = ApiErrorValues(max = 7)).toMessage())
        // The books can have a place on another tray, so the wishlist has the better sentence.
        val trays = ApiError(ApiErrorCode.DELIVERY_CHANGED, SENTENCE, ApiErrorReason.WISHLIST_CHANGED)
        assertEquals("client.refusal.wishlist-changed", trays.toMessage().id)
    }

    @Test
    fun eachWrongValueHasAMessage() {
        for (value in ValueName.entries) for (error in ValidationError.entries) {
            assertIsOfTheCatalog(Validation.Invalid(error, value, 1, 2).toMessage(), "$value $error")
        }
        assertEquals(IsbnError.entries.size, IsbnError.entries.map { it.toMessage() }.distinct().size)
    }

    private fun assertIsOfTheCatalog(message: Message, case: String) {
        assertTrue(message.id.startsWith("client."), case)
        assertTrue(message.args.values.none { SENTENCE in it.toString() }, "$case: $message")
    }
}
