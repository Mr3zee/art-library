package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.domain.Validation

internal enum class ErrorKind {
    INVALID_VALUE,
    FORBIDDEN,
    NOT_FOUND,
    ALREADY_EXISTS,
    WRONG_STATE,
    LOCK_CHANGED,
    LIMIT_REACHED,
}

/**
 * The request can't succeed. A transaction that throws it changes nothing.
 *
 * @property message the user sees it only without a [reason]
 * @property reason the app has a text for it
 */
internal class RequestException(val kind: ErrorKind, override val message: String, val reason: RefusalReason? = null) : Exception(message)

internal fun fail(kind: ErrorKind, message: String, reason: RefusalReason? = null): Nothing = throw RequestException(kind, message, reason)

internal fun invalid(message: String): Nothing = fail(ErrorKind.INVALID_VALUE, message)

internal fun notFound(message: String): Nothing = fail(ErrorKind.NOT_FOUND, message)

internal fun <T : Any> Validation<T>.orInvalid(): T = when (this) {
    is Validation.Valid -> value
    is Validation.Invalid -> invalid(message)
}
