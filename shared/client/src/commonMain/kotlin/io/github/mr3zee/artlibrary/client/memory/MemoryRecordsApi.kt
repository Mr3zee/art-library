package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordSearchResponse
import io.github.mr3zee.artlibrary.api.records.toApi
import io.github.mr3zee.artlibrary.api.records.toDomain
import io.github.mr3zee.artlibrary.client.records.RecordsApi
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ManualRecord
import io.github.mr3zee.artlibrary.domain.RecordDetails
import io.github.mr3zee.artlibrary.domain.RecordLimits
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.searchText
import io.github.mr3zee.artlibrary.domain.sortTitle
import io.github.mr3zee.artlibrary.domain.validateManualRecord
import io.github.mr3zee.artlibrary.domain.validateRecordYear
import io.github.mr3zee.artlibrary.domain.validateSearchLimit
import io.github.mr3zee.artlibrary.domain.validateSearchQuery
import io.github.mr3zee.artlibrary.domain.wingOf
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant

/** @property createdBy the ID of the account, or `null` for a record that is visible to all, as from a source */
internal class StoredRecord(val id: String, val data: ManualRecord, val cover: RecordCover?, val createdBy: String?, val createdAt: Instant) {
    val kind: ItemKind get() = data.details.kind
    val searchText = listOfNotNull(data.title, data.originalTitle).joinToString(" ", transform = ::searchText)
    val sortTitle = sortTitle(data.title)

    fun toApi() = MediaRecord(
        id, data.title, data.originalTitle, data.originalLanguage, data.year, cover, manual = createdBy != null, details = data.details.toApi(),
    )
}

internal class MemoryRecordsApi(
    private val state: MemoryState,
    private val call: MemoryCalls,
    private val openWings: Set<Wing>,
) : RecordsApi {
    override suspend fun search(kind: ItemKind, query: String, year: Int?, limit: Int): RecordSearchResponse = call {
        val account = state.session().account.id
        if (kind == ItemKind.BOOK) badRequest("Books have their own search.")
        requireOpen(kind)
        val text = searchText(validateSearchQuery(query).orBadRequest())
        year?.let { validateRecordYear(it).orBadRequest() }
        val size = validateSearchLimit(limit).orBadRequest()
        val words = text.split(' ')
        val found = state.records.values
            .filter { it.createdBy == null || it.createdBy == account }
            .filter { it.kind == kind && (year == null || it.data.year == year) && words.all { word -> word in it.searchText } }
            .sortedWith(compareByDescending<StoredRecord> { it.searchText.startsWith(text) || it.sortTitle.startsWith(text) }.thenBy { it.sortTitle })
        RecordSearchResponse(found.take(size).map { it.toApi() })
    }

    override suspend fun get(recordId: String): MediaRecord = call {
        state.session()
        val record = find(recordId)
        requireOpen(record.kind)
        record.toApi()
    }

    override suspend fun createManual(request: ManualRecordRequest): MediaRecord = call {
        state.session().failIfAsked()
        val account = state.session().account.id
        val data = check(request)
        val now = state.clock.now()
        if (state.records.values.count { it.createdBy == account && it.createdAt > now - 1.days } >= RecordLimits.MAX_NEW_RECORDS_PER_DAY) {
            fail(429, ApiErrorCode.TOO_MANY_REQUESTS, "You wrote too many records today.")
        }
        requireFreeCodes(account, data, changed = null)
        store(StoredRecord(state.nextId("record"), data, cover(request.coverKey), account, now))
    }

    override suspend fun updateManual(recordId: String, request: ManualRecordRequest): MediaRecord = call {
        state.session().failIfAsked()
        val account = state.session().account.id
        val data = check(request)
        val old = find(recordId)
        if (old.createdBy != account) fail(403, ApiErrorCode.FORBIDDEN, "Only the account that created the record can change it.")
        if (old.kind != data.details.kind) badRequest("The kind of a record can't change.")
        requireFreeCodes(account, data, changed = recordId)
        store(StoredRecord(recordId, data, cover(request.coverKey), account, old.createdAt))
    }

    override suspend fun ownPlatforms(): List<OwnPlatform> = call {
        val account = state.session().account.id
        requireOpen(ItemKind.GAME)
        platformsOf(account).map { it.second }.distinctBy { it.code }.sortedBy { it.code }.map { it.toApi() }
    }

    private fun requireOpen(kind: ItemKind) {
        if (wingOf(kind) !in openWings) notFound("This wing isn't open.")
    }

    private fun check(request: ManualRecordRequest): ManualRecord {
        requireOpen(request.details.toDomain().kind)
        return validateManualRecord(request.toDomain()).orBadRequest()
    }

    private fun find(id: String): StoredRecord = state.records[id] ?: notFound("This record doesn't exist.")

    private fun store(record: StoredRecord): MediaRecord {
        state.records[record.id] = record
        return record.toApi()
    }

    private fun cover(key: String?): RecordCover? = optionalText(key)?.let {
        state.covers[it] ?: conflict(ApiErrorCode.COVER_NOT_FOUND, "The cover doesn't exist. Upload it again.")
    }

    private fun platformsOf(account: String) = state.records.values.filter { it.createdBy == account }
        .flatMap { record -> (record.data.details as? RecordDetails.Game)?.editions.orEmpty().mapNotNull { it.ownPlatform }.map { record.id to it } }

    private fun requireFreeCodes(account: String, data: ManualRecord, changed: String?) {
        val wanted = (data.details as? RecordDetails.Game)?.editions.orEmpty().mapNotNull { it.ownPlatform }
        val used = platformsOf(account).filter { it.first != changed }.map { it.second }
        for (platform in used) {
            if (wanted.any { it.code == platform.code && searchText(it.name) != searchText(platform.name) }) {
                conflict(ApiErrorCode.PLATFORM_CODE_USED, "Your platform ${platform.name} has the code ${platform.code}.")
            }
        }
    }
}
