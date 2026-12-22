package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.AddItemRequest
import io.github.mr3zee.artlibrary.library.v1.AddItemResponse
import io.github.mr3zee.artlibrary.library.v1.AddReadRequest
import io.github.mr3zee.artlibrary.library.v1.AddReadResponse
import io.github.mr3zee.artlibrary.library.v1.CreateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.CreateCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.CreateShelfRequest
import io.github.mr3zee.artlibrary.library.v1.CreateShelfResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteReadRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteReadResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteShelfRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteShelfResponse
import io.github.mr3zee.artlibrary.library.v1.GetLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.GetLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.MoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.MoveItemResponse
import io.github.mr3zee.artlibrary.library.v1.MoveShelfRequest
import io.github.mr3zee.artlibrary.library.v1.MoveShelfResponse
import io.github.mr3zee.artlibrary.library.v1.RemoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.RemoveItemResponse
import io.github.mr3zee.artlibrary.library.v1.RenameShelfRequest
import io.github.mr3zee.artlibrary.library.v1.RenameShelfResponse
import io.github.mr3zee.artlibrary.library.v1.ReorderShelfRequest
import io.github.mr3zee.artlibrary.library.v1.ReorderShelfResponse
import io.github.mr3zee.artlibrary.library.v1.SetFormatRequest
import io.github.mr3zee.artlibrary.library.v1.SetFormatResponse
import io.github.mr3zee.artlibrary.library.v1.SetStatusRequest
import io.github.mr3zee.artlibrary.library.v1.SetStatusResponse
import io.github.mr3zee.artlibrary.library.v1.UpdateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.UpdateReadRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateReadResponse
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

// TODO(WP3): implement items, reads, shelves, and custom statuses.
internal class LibraryServiceImpl : LibraryService {
    override suspend fun getLibrary(message: GetLibraryRequest): GetLibraryResponse = unimplemented()

    override suspend fun addItem(message: AddItemRequest): AddItemResponse = unimplemented()

    override suspend fun moveItem(message: MoveItemRequest): MoveItemResponse = unimplemented()

    override suspend fun reorderShelf(message: ReorderShelfRequest): ReorderShelfResponse = unimplemented()

    override suspend fun removeItem(message: RemoveItemRequest): RemoveItemResponse = unimplemented()

    override suspend fun setStatus(message: SetStatusRequest): SetStatusResponse = unimplemented()

    override suspend fun setFormat(message: SetFormatRequest): SetFormatResponse = unimplemented()

    override suspend fun addRead(message: AddReadRequest): AddReadResponse = unimplemented()

    override suspend fun updateRead(message: UpdateReadRequest): UpdateReadResponse = unimplemented()

    override suspend fun deleteRead(message: DeleteReadRequest): DeleteReadResponse = unimplemented()

    override suspend fun createShelf(message: CreateShelfRequest): CreateShelfResponse = unimplemented()

    override suspend fun renameShelf(message: RenameShelfRequest): RenameShelfResponse = unimplemented()

    override suspend fun moveShelf(message: MoveShelfRequest): MoveShelfResponse = unimplemented()

    override suspend fun deleteShelf(message: DeleteShelfRequest): DeleteShelfResponse = unimplemented()

    override suspend fun createCustomStatus(message: CreateCustomStatusRequest): CreateCustomStatusResponse =
        unimplemented()

    override suspend fun updateCustomStatus(message: UpdateCustomStatusRequest): UpdateCustomStatusResponse =
        unimplemented()

    override suspend fun deleteCustomStatus(message: DeleteCustomStatusRequest): DeleteCustomStatusResponse =
        unimplemented()
}

internal fun unimplemented(): Nothing = throw GrpcStatusCode.UNIMPLEMENTED.asException()
