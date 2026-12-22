package io.github.mr3zee.artlibrary.domain

/** The names are part of the HTTP API. */
enum class BuiltInStatus { UNREAD, READING, READ, POSTPONED, DROPPED }

/** The names are part of the HTTP API. */
enum class BookFormat { PAPER, EBOOK, AUDIOBOOK }

/** The status of a library item. A wishlist item has no status. */
sealed interface ItemStatus {
    data class BuiltIn(val status: BuiltInStatus) : ItemStatus

    /** @property id the ID of the custom status */
    data class Custom(val id: String) : ItemStatus

    companion object {
        /** The status of an item that comes to a shelf from outside of the library. */
        val INITIAL: ItemStatus = BuiltIn(BuiltInStatus.UNREAD)
    }
}

/** Returns the status after the user adds a read. */
fun ItemStatus.afterNewRead(): ItemStatus = when (this) {
    is ItemStatus.BuiltIn -> when (status) {
        BuiltInStatus.UNREAD, BuiltInStatus.READING -> ItemStatus.BuiltIn(BuiltInStatus.READ)
        BuiltInStatus.READ, BuiltInStatus.POSTPONED, BuiltInStatus.DROPPED -> this
    }

    is ItemStatus.Custom -> this
}
