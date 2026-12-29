package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.CoverSize
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.Record
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.common.backendFailure
import io.github.mr3zee.artlibrary.common.callBackend
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode

/** A record with the longest allowed lists has about 170 KB, so 500 of them don't fit into one answer. */
private const val RECORDS_PER_CALL = 200

/**
 * The records of the items of all wings. The catalog has two services: one for the books, and one for films, series, and games. The caller checked before
 * that the friend can see the items.
 */
internal class CatalogRecords(private val books: CatalogService, private val others: RecordService) {
    /**
     * Returns the records by their IDs, without the ones that the catalog doesn't have. A log line about them would show the visit to the administrator
     * (P-049). The gateway logs them when the owner loads the library.
     *
     * @param ids at most 500
     */
    suspend fun find(wing: Wing, ids: List<String>): Map<String, RecordForFriend> {
        if (wing == Wing.BOOKS) return editions(ids).associate { it.id to RecordForFriend(it.toShared(), it.coverKey) }
        return ids.chunked(RECORDS_PER_CALL).flatMap { records(it) }
            .mapNotNull { record -> record.toShared()?.let { record.id to RecordForFriend(it, record.coverKey) } }.toMap()
    }

    /** Returns `null` for an unknown record, and for one without a cover. */
    suspend fun coverKey(wing: Wing, id: String): String? =
        if (wing == Wing.BOOKS) editions(listOf(id)).singleOrNull()?.coverKey else records(listOf(id)).singleOrNull()?.coverKey

    private val Edition.coverKey: String? get() = if (presence.hasCover) cover.key else null

    private val Record.coverKey: String? get() = if (presence.hasCover) cover.key else null

    private suspend fun editions(ids: List<String>): List<Edition> = callBackend { books.getEditions(GetEditionsRequest { this.ids = ids }) }.editions

    private suspend fun records(ids: List<String>): List<Record> = callBackend { others.getRecords(GetRecordsRequest { this.ids = ids }) }.records

    /** The covers of all wings are in one service. [onMissing]: the catalog has no image for the key. */
    fun readCover(key: String, size: CoverSize, onMissing: () -> Nothing): Flow<ReadCoverResponse> =
        books.readCover(ReadCoverRequest {
            coverKey = key
            this.size = size
        }).catch { e ->
            if (e !is GrpcStatusException) throw e
            if (e.status.statusCode == GrpcStatusCode.NOT_FOUND) onMissing()
            throw backendFailure(e)
        }
}
