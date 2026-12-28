package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.toRefusal
import io.github.mr3zee.artlibrary.domain.Validation

/**
 * An error that the contract of the catalog names.
 *
 * @property message for the log and for `curl`. The user never sees it.
 * @property refusal the app makes its sentence from it
 */
internal class CatalogException(val kind: Kind, override val message: String, val refusal: Refusal = Refusal()) : Exception(message) {
    enum class Kind { INVALID, NOT_FOUND, FORBIDDEN, CONFLICT, TAKEN, BUSY, UNAVAILABLE }
}

internal fun invalid(message: String, refusal: Refusal = Refusal()): Nothing = throw CatalogException(CatalogException.Kind.INVALID, message, refusal)

internal fun invalid(message: String, reason: RefusalReason): Nothing = invalid(message, Refusal(reason))

internal fun notFound(message: String): Nothing = throw CatalogException(CatalogException.Kind.NOT_FOUND, message)

internal fun noCover(): Nothing = throw CatalogException(CatalogException.Kind.CONFLICT, "The cover doesn't exist. Upload it again.")

internal fun <T : Any> Validation<T>.orInvalid(): T = when (this) {
    is Validation.Valid -> value
    is Validation.Invalid -> invalid(toString(), toRefusal())
}
