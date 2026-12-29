package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.common.callBackend
import io.github.mr3zee.artlibrary.common.refusal
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.library.v1.CreateDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.ListWingsRequest
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.uuid.Uuid
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.asException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode

/** The calls to the `library` service in the name of one account. */
interface OwnLibrary {
    /** Fails with `NOT_FOUND` as `AddItem` does: no account has the ID, or the account didn't open the room of the books. */
    suspend fun checkCanAddBooks(accountId: Uuid)

    /**
     * Makes a list for the porter's trolley. The library gets only the ISBNs, and nothing else of the import.
     *
     * @param key a second call with the same key returns the delivery of the first one, as long as it exists
     * @return `null` when the waiting deliveries have no space for the list
     */
    suspend fun createDelivery(accountId: Uuid, key: String, isbns: List<Isbn13>): CreatedDelivery?
}

/** @property lines the lines that wait in the delivery now, in their order */
data class CreatedDelivery(val id: Uuid, val lines: List<Line>) {
    data class Line(val id: Uuid, val text: String)
}

class GrpcOwnLibrary(private val library: LibraryService) : OwnLibrary {
    override suspend fun checkCanAddBooks(accountId: Uuid) {
        val opened = callBackend(GrpcStatusCode.NOT_FOUND) { library.listWings(ListWingsRequest { this.accountId = accountId.toString() }) }.wings
        if (opened.none { it.wing == Wing.BOOKS }) throw GrpcStatusCode.NOT_FOUND.asException("The account didn't open this wing.")
    }

    override suspend fun createDelivery(accountId: Uuid, key: String, isbns: List<Isbn13>): CreatedDelivery? {
        val response = try {
            callBackend(GrpcStatusCode.NOT_FOUND, GrpcStatusCode.RESOURCE_EXHAUSTED) {
                library.createDelivery(CreateDeliveryRequest {
                    this.accountId = accountId.toString()
                    wing = Wing.BOOKS
                    this.key = key
                    lines = isbns.map { it.value }
                })
            }
        } catch (e: GrpcStatusException) {
            // The refusal has the limit of the lines. Without it, the call failed for another reason.
            if (e.status.statusCode == GrpcStatusCode.RESOURCE_EXHAUSTED && e.refusal.max != null) return null
            throw e
        }
        val delivery = response.change.deliveries.single { it.id == response.deliveryId }
        return CreatedDelivery(Uuid.parse(delivery.id), delivery.lines.map { CreatedDelivery.Line(Uuid.parse(it.id), it.text) })
    }
}
