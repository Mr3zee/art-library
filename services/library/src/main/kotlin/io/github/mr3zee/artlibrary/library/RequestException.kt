package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.toRefusal
import io.github.mr3zee.artlibrary.domain.Validation

enum class ErrorKind {
    INVALID_VALUE,
    UNAUTHENTICATED,
    FORBIDDEN,
    NOT_FOUND,
    ALREADY_EXISTS,
    WRONG_STATE,

    /** Another device changed the data that the client showed to the user. */
    CHANGED_ELSEWHERE,
    LIMIT_REACHED,
}

/**
 * The request can't succeed. A transaction that throws it changes nothing.
 *
 * @property message for the log and for `curl`. The user never sees it.
 * @property refusal the app makes its sentence from it
 */
class RequestException(val kind: ErrorKind, override val message: String, val refusal: Refusal = Refusal()) : Exception(message)

internal fun fail(kind: ErrorKind, message: String, refusal: Refusal = Refusal()): Nothing = throw RequestException(kind, message, refusal)

internal fun fail(kind: ErrorKind, message: String, reason: RefusalReason): Nothing = fail(kind, message, Refusal(reason))

internal fun invalid(message: String, reason: RefusalReason? = null): Nothing = fail(ErrorKind.INVALID_VALUE, message, Refusal(reason))

internal fun notFound(message: String): Nothing = fail(ErrorKind.NOT_FOUND, message)

internal fun <T : Any> Validation<T>.orInvalid(): T = when (this) {
    is Validation.Valid -> value
    is Validation.Invalid -> fail(ErrorKind.INVALID_VALUE, toString(), toRefusal())
}
