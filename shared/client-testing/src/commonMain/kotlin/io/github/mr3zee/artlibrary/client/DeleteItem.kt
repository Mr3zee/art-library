package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.client.library.LibraryApi

/** Deletes an item from each place through the crate. Without the crate, only an untouched item of the cart can go. */
suspend fun LibraryApi.deleteItem(itemId: String): LibraryChange {
    val crated = getLibrary().crate.map { it.item.id }
    if (itemId !in crated) putInCrate(itemId, crated)
    return emptyCrate(listOf(itemId))
}
