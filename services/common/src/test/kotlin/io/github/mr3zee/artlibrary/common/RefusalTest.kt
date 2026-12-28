package io.github.mr3zee.artlibrary.common

import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.ValueName
import io.github.mr3zee.artlibrary.domain.validateShelfName
import kotlinx.rpc.grpc.GrpcMetadata
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.append
import kotlinx.rpc.grpc.asException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

class RefusalTest {
    private fun sent(refusal: Refusal) = GrpcStatusCode.FAILED_PRECONDITION.asRefusal("A text for the log.", refusal).refusal

    @Test
    fun eachReasonAndEachValueArrives() {
        for (reason in RefusalReason.entries) assertEquals(Refusal(reason), sent(Refusal(reason)))
        for (value in ValueName.entries) assertEquals(Refusal(value = value), sent(Refusal(value = value)))
        for (kind in ItemKind.entries) assertEquals(Refusal(itemKind = kind), sent(Refusal(itemKind = kind)))
        assertEquals(Refusal(min = 0, max = 200), sent(Refusal(min = 0, max = 200)))
        assertEquals(Refusal(), sent(Refusal()))
    }

    /** A service of another release, or a mistake in a service, can send a text. It never reaches the app. */
    @Test
    fun aTextInATrailerIsNoRefusal() {
        val sentence = "The library sends you a sentence."
        val trailers = GrpcMetadata {
            for (name in listOf("", "-value", "-min", "-max", "-item-kind")) append("art-library-refusal$name", sentence)
        }
        assertEquals(Refusal(), GrpcStatusCode.FAILED_PRECONDITION.asException(sentence, trailers).refusal)
    }

    /** The reason of another instance has another trailer, and this function doesn't read it. */
    @Test
    fun theReasonOfAnotherInstanceIsNoRefusal() {
        val trailers = GrpcMetadata { append("art-library-reason", RefusalReason.LAST_SHELF.name) }
        assertEquals(Refusal(), GrpcStatusCode.NOT_FOUND.asException("", trailers).refusal)
    }

    @Test
    fun aWrongValueHasItsNameAndItsLimit() {
        val tooLong = assertIs<Validation.Invalid>(validateShelfName("a".repeat(61)))
        assertEquals(Refusal(RefusalReason.TOO_LONG, ValueName.SHELF_NAME, max = 60), tooLong.toRefusal())
    }
}
