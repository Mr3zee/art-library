package io.github.mr3zee.artlibrary.domain

/** The names are part of the HTTP API. The client has the words for each kind: `FINISHED` is "Read" for a book and "Watched" for a film. */
enum class BuiltInStatus {
    NOT_STARTED, IN_PROGRESS, FINISHED, POSTPONED, DROPPED,

    /** Only for a series: the next season isn't out yet. */
    WAITING,

    /** Only for a game: nobody can finish it. */
    ENDLESS,
}

/** The statuses that an item of the [kind] can have, in the order of the ribbon card. */
fun builtInStatusesOf(kind: ItemKind): List<BuiltInStatus> = BuiltInStatus.entries.filter {
    when (it) {
        BuiltInStatus.WAITING -> kind == ItemKind.SERIES
        BuiltInStatus.ENDLESS -> kind == ItemKind.GAME
        else -> true
    }
}

/** The statuses that suit each kind of the [wing]. Only these can replace an own status, because items of all kinds of the wing can have it. */
fun builtInStatusesOf(wing: Wing): List<BuiltInStatus> =
    ItemKind.entries.filter { wingOf(it) == wing }.map { builtInStatusesOf(it) }.reduce { common, next -> common.filter { it in next } }

/** The names are part of the HTTP API. */
enum class BookFormat { PAPER, EBOOK, AUDIOBOOK }

/** The status of a library item. A wishlist item has no status. */
sealed interface ItemStatus {
    data class BuiltIn(val status: BuiltInStatus) : ItemStatus

    /** @property id the ID of the custom status */
    data class Custom(val id: String) : ItemStatus

    companion object {
        /** The status of an item that comes to a shelf from outside of the library. */
        val INITIAL: ItemStatus = BuiltIn(BuiltInStatus.NOT_STARTED)
    }
}

/** Returns the status after the user adds an experience of the complete work. One of a season doesn't change the status. */
fun ItemStatus.afterNewExperience(): ItemStatus = when (this) {
    is ItemStatus.BuiltIn -> when (status) {
        BuiltInStatus.NOT_STARTED, BuiltInStatus.IN_PROGRESS -> ItemStatus.BuiltIn(BuiltInStatus.FINISHED)
        BuiltInStatus.FINISHED, BuiltInStatus.POSTPONED, BuiltInStatus.DROPPED, BuiltInStatus.WAITING, BuiltInStatus.ENDLESS -> this
    }

    is ItemStatus.Custom -> this
}
