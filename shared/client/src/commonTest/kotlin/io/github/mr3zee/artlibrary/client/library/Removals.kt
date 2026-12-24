package io.github.mr3zee.artlibrary.client.library

/** A removal with a slip. The rules of the slip are the same for each kind, and a missing book is easy to find in a library. */
internal fun UndoStore.removeWithSlip(itemId: String) {
    remove(RemovedKind.STATUS, "It is removed.", { it.withoutItem(itemId) }, { it.item(itemId) == null }) { removeItem(itemId) }
}
