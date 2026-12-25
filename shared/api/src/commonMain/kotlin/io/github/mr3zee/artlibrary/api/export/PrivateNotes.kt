package io.github.mr3zee.artlibrary.api.export

import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem

/**
 * The library as if the owner never wrote a private note. This is the only rule for the option of P-147: all files of an export are made from its
 * result.
 */
internal fun Library.withoutPrivateNotes(): Library = copy(
    items = items.map { it.withoutPrivateNotes() },
    crate = crate.map { it.copy(item = it.item.withoutPrivateNotes()) },
)

private fun LibraryItem.withoutPrivateNotes(): LibraryItem = copy(
    privateNotes = null,
    crossedOut = crossedOut.filter { it.kind != CrossedOutKind.NOTES },
    // A season is in the list only while it has a value.
    seasons = seasons.map { it.copy(privateNotes = null) }.filter { it.episodes > 0 || it.opinion != null },
)
