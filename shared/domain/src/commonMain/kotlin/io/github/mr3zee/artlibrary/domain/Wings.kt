package io.github.mr3zee.artlibrary.domain

/** What an item is. */
enum class ItemKind { BOOK, FILM, SERIES, GAME }

/** A part of a library. It loads, changes, and is visited as one. */
enum class Wing { BOOKS, VIDEO, GAMES }

/** The only place that knows which kinds share a wing. */
fun wingOf(kind: ItemKind): Wing = when (kind) {
    ItemKind.BOOK -> Wing.BOOKS
    ItemKind.FILM, ItemKind.SERIES -> Wing.VIDEO
    ItemKind.GAME -> Wing.GAMES
}

/** The wings that this release has. For everybody outside, a closed wing is one that doesn't exist. */
val OPEN_WINGS: Set<Wing> = setOf(Wing.BOOKS)
