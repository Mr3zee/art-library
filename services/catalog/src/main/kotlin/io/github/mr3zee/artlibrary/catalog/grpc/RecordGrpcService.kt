package io.github.mr3zee.artlibrary.catalog.grpc

import io.github.mr3zee.artlibrary.catalog.core.RecordService
import io.github.mr3zee.artlibrary.catalog.source.SourceRegistry
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualRecordRequest
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualRecordResponse
import io.github.mr3zee.artlibrary.catalog.v1.GetRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetRecordsResponse
import io.github.mr3zee.artlibrary.catalog.v1.ListOwnPlatformsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListOwnPlatformsResponse
import io.github.mr3zee.artlibrary.catalog.v1.SearchRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.SearchRecordsResponse
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualRecordRequest
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualRecordResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.catalog.v1.RecordService as ProtoRecordService

/** Converts between the messages of `records.proto` and the functions of the catalog. */
internal class RecordGrpcService(private val records: RecordService, private val sources: SourceRegistry) : ProtoRecordService {
    override suspend fun createManualRecord(message: CreateManualRecordRequest): CreateManualRecordResponse = withStatus {
        val values = message.record
        val created = records.createManual(message.accountId, values.toDomain(), values.coverKeyOrNull())
        CreateManualRecordResponse { record = created.toProto() }
    }

    override suspend fun updateManualRecord(message: UpdateManualRecordRequest): UpdateManualRecordResponse = withStatus {
        val values = message.record
        val updated = records.updateManual(message.recordId, message.accountId, values.toDomain(), values.coverKeyOrNull())
        UpdateManualRecordResponse { record = updated.toProto() }
    }

    override suspend fun getRecords(message: GetRecordsRequest): GetRecordsResponse = withStatus {
        val (found, missing) = records.get(message.ids)
        GetRecordsResponse {
            records = found.map { it.toProto() }
            missingIds = missing
        }
    }

    override suspend fun searchRecords(message: SearchRecordsRequest): SearchRecordsResponse = withStatus {
        val kind = message.kind.toDomain()
        val found = records.search(message.accountId, kind, message.query, message.year.takeIf { message.presence.hasYear }, message.limit)
        SearchRecordsResponse {
            records = found.map { it.toProto() }
            hasSource = sources.hasSource(kind)
        }
    }

    override suspend fun listOwnPlatforms(message: ListOwnPlatformsRequest): ListOwnPlatformsResponse = withStatus {
        val found = records.ownPlatforms(message.accountId)
        ListOwnPlatformsResponse { platforms = found.map { it.toProto() } }
    }
}
