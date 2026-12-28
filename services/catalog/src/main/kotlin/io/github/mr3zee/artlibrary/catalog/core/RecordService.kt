package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.catalog.core.CatalogException.Kind
import io.github.mr3zee.artlibrary.catalog.cover.CoverService
import io.github.mr3zee.artlibrary.catalog.storage.RecordRepository
import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.cleanName
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ManualRecord
import io.github.mr3zee.artlibrary.domain.OwnPlatform
import io.github.mr3zee.artlibrary.domain.RecordDetails
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateManualRecord
import io.github.mr3zee.artlibrary.domain.validateRecordYear
import io.github.mr3zee.artlibrary.domain.validateSearchLimit
import io.github.mr3zee.artlibrary.domain.validateSearchQuery

/** The films, the series, and the games of the catalog. `records.proto` has the rules of each function. */
internal class RecordService(private val records: RecordRepository, private val covers: CoverService) {
    suspend fun createManual(accountId: String, values: ManualRecord, coverKey: String?): StoredRecord {
        checkAccount(accountId)
        val data = validateManualRecord(values.cleaned()).orInvalid()
        return records.createManual(accountId, data, findCover(coverKey))
    }

    suspend fun updateManual(id: String, accountId: String, values: ManualRecord, coverKey: String?): StoredRecord {
        checkAccount(accountId)
        val data = validateManualRecord(values.cleaned()).orInvalid()
        val uuid = parseUuid(id)
        val owner = uuid?.let { records.findOwner(it) } ?: notFound("This record doesn't exist.")
        if (owner.accountId != accountId) {
            throw CatalogException(Kind.FORBIDDEN, "Only the account that created the record can change it.", Refusal(RefusalReason.OTHER_CREATOR))
        }
        if (owner.kind != data.details.kind) invalid("The kind of a record can't change.")
        return records.updateManual(uuid, accountId, data, findCover(coverKey))
    }

    private suspend fun findCover(key: String?): Cover? = optionalText(key)?.let { covers.find(it) ?: noCover() }

    /** Returns the records in the order of [ids], and the IDs without a record. */
    suspend fun get(ids: List<String>): Pair<List<StoredRecord>, List<String>> {
        if (ids.size > MAX_IDS) invalid("A request has at most $MAX_IDS records.")
        val uuids = ids.distinct().associateWith(::parseUuid)
        val found = records.findAll(uuids.values.filterNotNull().distinct()).associateBy { it.id }
        val results = uuids.map { (id, uuid) -> id to found[uuid?.toString()] }
        return results.mapNotNull { it.second }.distinctBy { it.id } to results.filter { it.second == null }.map { it.first }
    }

    suspend fun search(accountId: String, kind: ItemKind, query: String, year: Int?, limit: Int): List<StoredRecord> {
        checkAccount(accountId)
        val text = validateSearchQuery(query).orInvalid()
        year?.let { validateRecordYear(it).orInvalid() }
        validateSearchLimit(limit).orInvalid()
        return records.search(accountId, kind, text, year, limit)
    }

    suspend fun ownPlatforms(accountId: String): List<OwnPlatform> {
        checkAccount(accountId)
        return records.ownPlatforms(accountId)
    }

    private companion object {
        const val MAX_IDS = 500
    }
}

/** A friend sees the texts, as for a book (T-101). */
private fun ManualRecord.cleaned() = copy(
    title = cleanName(title),
    originalTitle = originalTitle?.let(::cleanName),
    details = when (val details = details) {
        is RecordDetails.Film -> details.copy(directors = details.directors.map(::cleanName))
        is RecordDetails.Series -> details.copy(
            creators = details.creators.map(::cleanName),
            seasons = details.seasons.map { season -> season.copy(name = season.name?.let(::cleanName)) },
        )

        is RecordDetails.Game -> details.copy(
            developers = details.developers.map(::cleanName),
            publishers = details.publishers.map(::cleanName),
            editions = details.editions.map { edition ->
                edition.copy(ownPlatform = edition.ownPlatform?.let { it.copy(name = cleanName(it.name)) })
            },
            parts = details.parts.map { it.copy(name = cleanName(it.name)) },
        )
    },
)
