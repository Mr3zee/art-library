package io.github.mr3zee.artlibrary.library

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

/** The request can't succeed. The user sees the [message]. A transaction that throws it changes nothing. */
class RequestException(val kind: ErrorKind, override val message: String) : Exception(message)

internal fun fail(kind: ErrorKind, message: String): Nothing = throw RequestException(kind, message)

internal fun invalid(message: String): Nothing = fail(ErrorKind.INVALID_VALUE, message)

internal fun notFound(message: String): Nothing = fail(ErrorKind.NOT_FOUND, message)

internal fun <T : Any> Validation<T>.orInvalid(): T = when (this) {
    is Validation.Valid -> value
    is Validation.Invalid -> invalid(message)
}
