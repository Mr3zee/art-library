package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.ListWingsRequest
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.uuid.Uuid
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

/** The calls to the `library` service in the name of one account. */
fun interface OwnLibrary {
    /** Fails with `NOT_FOUND` as `AddItem` does: no account has the ID, or the account didn't open the room of the books. */
    suspend fun checkCanAddBooks(accountId: Uuid)
}

class GrpcOwnLibrary(private val library: LibraryService) : OwnLibrary {
    override suspend fun checkCanAddBooks(accountId: Uuid) {
        val opened = library.listWings(ListWingsRequest { this.accountId = accountId.toString() }).wings
        if (opened.none { it.wing == Wing.BOOKS }) throw GrpcStatusCode.NOT_FOUND.asException("The account didn't open this wing.")
    }
}
