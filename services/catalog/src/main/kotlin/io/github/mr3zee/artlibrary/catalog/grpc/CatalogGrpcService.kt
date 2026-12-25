package io.github.mr3zee.artlibrary.catalog.grpc

import io.github.mr3zee.artlibrary.catalog.core.AccountData
import io.github.mr3zee.artlibrary.catalog.core.CatalogException
import io.github.mr3zee.artlibrary.catalog.core.CatalogException.Kind
import io.github.mr3zee.artlibrary.catalog.core.EditionService
import io.github.mr3zee.artlibrary.catalog.core.IsbnBatchService
import io.github.mr3zee.artlibrary.catalog.cover.CoverService
import io.github.mr3zee.artlibrary.catalog.v1.CancelIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.CancelIsbnBatchResponse
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.CoverHeader
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualEditionResponse
import io.github.mr3zee.artlibrary.catalog.v1.DeleteAccountDataRequest
import io.github.mr3zee.artlibrary.catalog.v1.DeleteAccountDataResponse
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsResponse
import io.github.mr3zee.artlibrary.catalog.v1.GetIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetIsbnBatchResponse
import io.github.mr3zee.artlibrary.catalog.v1.ImportEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.ImportEditionResponse
import io.github.mr3zee.artlibrary.catalog.v1.ListIsbnBatchesRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListIsbnBatchesResponse
import io.github.mr3zee.artlibrary.catalog.v1.ListManualRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListManualRecordsResponse
import io.github.mr3zee.artlibrary.catalog.v1.ListUploadedCoversRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListUploadedCoversResponse
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnResponse
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.SearchEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.SearchEditionsResponse
import io.github.mr3zee.artlibrary.catalog.v1.StartIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.StartIsbnBatchResponse
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualEditionResponse
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.UploadedCover
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.withContext
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import java.nio.ByteBuffer
import java.nio.channels.FileChannel

/** Converts between the messages of the contract and the functions of the catalog. */
internal class CatalogGrpcService(
    private val editions: EditionService,
    private val covers: CoverService,
    private val batches: IsbnBatchService,
    private val accountData: AccountData,
) : CatalogService {
    override suspend fun lookupByIsbn(message: LookupByIsbnRequest): LookupByIsbnResponse = withStatus {
        val found = editions.lookupByIsbn(message.isbn)
        LookupByIsbnResponse { edition = found.toProto() }
    }

    override suspend fun searchEditions(message: SearchEditionsRequest): SearchEditionsResponse = withStatus {
        val found = editions.search(message.query, message.limit)
        SearchEditionsResponse { candidates = found.map { it.toProto() } }
    }

    override suspend fun importEdition(message: ImportEditionRequest): ImportEditionResponse = withStatus {
        val imported = editions.import(message.source.toDomain(), message.sourceKey)
        ImportEditionResponse { edition = imported.toProto() }
    }

    override suspend fun createManualEdition(message: CreateManualEditionRequest): CreateManualEditionResponse =
        withStatus {
            val values = message.edition
            val created = editions.createManual(message.createdByAccountId, values.toDomain(), values.coverKeyOrNull())
            CreateManualEditionResponse { edition = created.toProto() }
        }

    override suspend fun updateManualEdition(message: UpdateManualEditionRequest): UpdateManualEditionResponse =
        withStatus {
            val values = message.edition
            val updated = editions.updateManual(
                message.editionId, message.accountId, values.toDomain(), values.coverKeyOrNull(),
            )
            UpdateManualEditionResponse { edition = updated.toProto() }
        }

    override suspend fun getEditions(message: GetEditionsRequest): GetEditionsResponse = withStatus {
        val (found, missing) = editions.get(message.ids)
        GetEditionsResponse {
            editions = found.map { it.toProto() }
            missingIds = missing
        }
    }

    override suspend fun uploadCover(message: UploadCoverRequest): UploadCoverResponse = withStatus {
        val stored = covers.upload(message.accountId, message.content.toByteArray(), message.contentType, message.copiedFromFriend)
        UploadCoverResponse { cover = stored.toProto() }
    }

    override fun readCover(message: ReadCoverRequest): Flow<ReadCoverResponse> = flow {
        withStatus { covers.open(message.coverKey, message.size.toDomain()) }.use { cover ->
            val size = withContext(Dispatchers.IO) { cover.file.size() }
            val header = CoverHeader {
                contentType = cover.contentType
                totalBytes = size
                width = cover.size.width
                height = cover.size.height
                fallback = cover.isFallback
            }
            emit(ReadCoverResponse { part = ReadCoverResponse.Part.Header(header) })
            while (true) {
                val bytes = withContext(Dispatchers.IO) { cover.file.readChunk() } ?: break
                emit(ReadCoverResponse { part = ReadCoverResponse.Part.Chunk(ByteString(bytes)) })
            }
        }
    }

    override suspend fun startIsbnBatch(message: StartIsbnBatchRequest): StartIsbnBatchResponse = withStatus {
        val started = batches.start(message.accountId, message.isbns, message.key.takeIf { message.presence.hasKey })
        StartIsbnBatchResponse { batch = started.toProto() }
    }

    override suspend fun getIsbnBatch(message: GetIsbnBatchRequest): GetIsbnBatchResponse = withStatus {
        val found = batches.get(message.batchId, message.accountId, message.cursor.takeIf { message.presence.hasCursor })
        GetIsbnBatchResponse { batch = found.toProto() }
    }

    override suspend fun cancelIsbnBatch(message: CancelIsbnBatchRequest): CancelIsbnBatchResponse = withStatus {
        val canceled = batches.cancel(message.batchId, message.accountId)
        CancelIsbnBatchResponse { batch = canceled.toProto() }
    }

    override suspend fun listIsbnBatches(message: ListIsbnBatchesRequest): ListIsbnBatchesResponse = withStatus {
        val found = batches.list(message.accountId)
        ListIsbnBatchesResponse { batches = found.map { it.toProto() } }
    }

    override suspend fun listManualRecords(message: ListManualRecordsRequest): ListManualRecordsResponse = withStatus {
        val ids = accountData.manualRecords(message.accountId)
        ListManualRecordsResponse { recordIds = ids.map { it.toString() } }
    }

    override suspend fun listUploadedCovers(message: ListUploadedCoversRequest): ListUploadedCoversResponse = withStatus {
        val uploaded = covers.uploadedBy(message.accountId)
        ListUploadedCoversResponse {
            covers = uploaded.map { (coverKey, size) ->
                UploadedCover {
                    key = coverKey
                    bytes = size
                }
            }
        }
    }

    override suspend fun deleteAccountData(message: DeleteAccountDataRequest): DeleteAccountDataResponse = withStatus {
        accountData.delete(message.accountId, keptRecords = message.keptRecordIds)
        DeleteAccountDataResponse {}
    }
}

private const val CHUNK_BYTES = 64 * 1024

private fun FileChannel.readChunk(): ByteArray? {
    val buffer = ByteBuffer.allocate(CHUNK_BYTES)
    do {
        val count = read(buffer)
    } while (count > 0)
    return if (buffer.position() == 0) null else buffer.array().copyOf(buffer.position())
}

internal inline fun <T> withStatus(block: () -> T): T = try {
    block()
} catch (e: CatalogException) {
    val code = when (e.kind) {
        Kind.INVALID -> GrpcStatusCode.INVALID_ARGUMENT
        Kind.NOT_FOUND -> GrpcStatusCode.NOT_FOUND
        Kind.FORBIDDEN -> GrpcStatusCode.PERMISSION_DENIED
        Kind.CONFLICT -> GrpcStatusCode.FAILED_PRECONDITION
        Kind.TAKEN -> GrpcStatusCode.ALREADY_EXISTS
        Kind.BUSY -> GrpcStatusCode.RESOURCE_EXHAUSTED
        Kind.UNAVAILABLE -> GrpcStatusCode.UNAVAILABLE
    }
    throw code.asException(e.message)
}
