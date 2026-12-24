package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.domain.Validation

/** An error that the contract of the catalog names. */
internal class CatalogException(val kind: Kind, override val message: String) : Exception(message) {
    enum class Kind { INVALID, NOT_FOUND, FORBIDDEN, CONFLICT, TAKEN, BUSY, UNAVAILABLE }
}

internal fun invalid(message: String): Nothing = throw CatalogException(CatalogException.Kind.INVALID, message)

internal fun notFound(message: String): Nothing = throw CatalogException(CatalogException.Kind.NOT_FOUND, message)

internal fun noCover(): Nothing = throw CatalogException(CatalogException.Kind.CONFLICT, "The cover doesn't exist. Upload it again.")

internal fun <T : Any> Validation<T>.orInvalid(): T = when (this) {
    is Validation.Valid -> value
    is Validation.Invalid -> invalid(message)
}
