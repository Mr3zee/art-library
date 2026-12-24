package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.domain.ItemKind

/**
 * The sources that this instance has. Only `startCatalog` knows which ones they are.
 *
 * @property books in the order in which a lookup asks them
 * @property media the sources of films, series, and games. Empty: no adapter exists yet, and users write these records by hand.
 */
internal class SourceRegistry(val books: List<BookSource>, val media: List<MediaSource> = emptyList()) {
    fun hasSource(kind: ItemKind): Boolean = if (kind == ItemKind.BOOK) books.isNotEmpty() else media.any { it.kind == kind }
}
