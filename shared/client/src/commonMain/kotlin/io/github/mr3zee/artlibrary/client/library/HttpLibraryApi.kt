package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.AddReadResponse
import io.github.mr3zee.artlibrary.api.library.CreateCustomStatusResponse
import io.github.mr3zee.artlibrary.api.library.CreateShelfResponse
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.notImplementedInWpc
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus

internal class HttpLibraryApi : LibraryApi {
    override suspend fun getLibrary(): Library = notImplementedInWpc()
    override suspend fun addItem(editionId: String, target: ItemTarget): AddItemResponse = notImplementedInWpc()
    override suspend fun moveItem(itemId: String, target: ItemTarget): LibraryChange = notImplementedInWpc()
    override suspend fun removeItem(itemId: String): LibraryChange = notImplementedInWpc()
    override suspend fun setStatus(itemId: String, status: StatusRef): LibraryChange = notImplementedInWpc()
    override suspend fun setFormat(itemId: String, format: BookFormat?): LibraryChange = notImplementedInWpc()
    override suspend fun addRead(itemId: String, request: ReadRequest): AddReadResponse = notImplementedInWpc()
    override suspend fun updateRead(readId: String, request: ReadRequest): LibraryChange = notImplementedInWpc()
    override suspend fun deleteRead(readId: String): LibraryChange = notImplementedInWpc()
    override suspend fun createShelf(name: String, index: Int): CreateShelfResponse = notImplementedInWpc()
    override suspend fun renameShelf(shelfId: String, name: String): LibraryChange = notImplementedInWpc()
    override suspend fun moveShelf(shelfId: String, index: Int): LibraryChange = notImplementedInWpc()

    override suspend fun reorderShelf(shelfId: String, itemIds: List<String>): LibraryChange = notImplementedInWpc()

    override suspend fun deleteShelf(shelfId: String, moveItemsToShelfId: String?): LibraryChange =
        notImplementedInWpc()

    override suspend fun createCustomStatus(request: CustomStatusRequest): CreateCustomStatusResponse =
        notImplementedInWpc()

    override suspend fun updateCustomStatus(statusId: String, request: CustomStatusRequest): LibraryChange =
        notImplementedInWpc()

    override suspend fun deleteCustomStatus(statusId: String, replacement: BuiltInStatus): LibraryChange =
        notImplementedInWpc()
}
