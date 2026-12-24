package io.github.mr3zee.artlibrary.client.records

import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.OwnPlatformsResponse
import io.github.mr3zee.artlibrary.api.records.RecordResponse
import io.github.mr3zee.artlibrary.api.records.RecordSearchResponse
import io.github.mr3zee.artlibrary.client.GatewayHttp
import io.github.mr3zee.artlibrary.client.jsonBody
import io.github.mr3zee.artlibrary.client.pathPart
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.ktor.client.request.parameter

internal class HttpRecordsApi(private val http: GatewayHttp) : RecordsApi {
    override suspend fun search(kind: ItemKind, query: String, year: Int?, limit: Int): RecordSearchResponse = http.get("records/search") {
        parameter("kind", kind.name)
        parameter("query", query)
        parameter("year", year)
        parameter("limit", limit)
    }

    override suspend fun get(recordId: String): MediaRecord = http.get<RecordResponse>("records/${pathPart(recordId)}").record

    override suspend fun createManual(request: ManualRecordRequest): MediaRecord =
        http.post<RecordResponse>("records/manual") { jsonBody(request) }.record

    override suspend fun updateManual(recordId: String, request: ManualRecordRequest): MediaRecord =
        http.put<RecordResponse>("records/manual/${pathPart(recordId)}") { jsonBody(request) }.record

    override suspend fun ownPlatforms(): List<OwnPlatform> = http.get<OwnPlatformsResponse>("records/platforms").platforms
}
