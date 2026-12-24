package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.catalog.core.CatalogException
import io.github.mr3zee.artlibrary.catalog.core.CatalogException.Kind
import io.github.mr3zee.artlibrary.catalog.core.Cover
import io.github.mr3zee.artlibrary.catalog.core.ExternalKey
import io.github.mr3zee.artlibrary.catalog.core.StoredRecord
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.domain.GameEdition
import io.github.mr3zee.artlibrary.domain.GamePart
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ManualRecord
import io.github.mr3zee.artlibrary.domain.OwnPlatform
import io.github.mr3zee.artlibrary.domain.RecordDetails
import io.github.mr3zee.artlibrary.domain.Season
import io.github.mr3zee.artlibrary.domain.searchText
import io.github.mr3zee.artlibrary.domain.sortTitle
import org.jetbrains.exposed.v1.core.LikePattern
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.like
import org.jetbrains.exposed.v1.core.neq
import org.jetbrains.exposed.v1.core.or
import org.jetbrains.exposed.v1.core.statements.UpdateBuilder
import org.jetbrains.exposed.v1.jdbc.Query
import org.jetbrains.exposed.v1.jdbc.batchInsert
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import java.util.UUID
import kotlin.time.Clock
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant

/** @property accountId `null` for a record from a source */
internal data class RecordOwner(val accountId: String?, val kind: ItemKind)

/** @param maxNewPerDay the records that one account can create in 24 hours */
internal class RecordRepository(
    private val database: ServiceDatabase,
    private val maxNewPerDay: Int,
    private val clock: Clock = Clock.System,
) {
    private val recordsWithTitles = Records.innerJoin(RecordTitles).leftJoin(Covers)

    suspend fun createManual(accountId: String, data: ManualRecord, cover: Cover?): StoredRecord = database.write {
        requireAccountAlone(accountId)
        val now = clock.now()
        requirePlaceToday(accountId, now)
        requireFreeCodes(accountId, data, changed = null)
        cover?.let { requireCover(it.key) }
        val recordId = UUID.randomUUID()
        Records.insert {
            it[id] = recordId
            it[createdAt] = now.toSql()
            it[kind] = data.details.kind
            it[recordSource] = MANUAL
            it[sourceKey] = recordId.toString()
            it[createdByAccountId] = accountId
            it.setData(data, cover, now)
        }
        insertParts(recordId, data)
        load { Records.id eq recordId }.single()
    }

    suspend fun updateManual(id: UUID, accountId: String, data: ManualRecord, cover: Cover?): StoredRecord = database.write {
        requireAccountAlone(accountId)
        requireFreeCodes(accountId, data, changed = id)
        cover?.let { requireCover(it.key) }
        Records.update({ Records.id eq id }) { it.setData(data, cover, clock.now()) }
        deleteParts(id)
        insertParts(id, data)
        load { Records.id eq id }.single()
    }

    suspend fun findOwner(id: UUID): RecordOwner? = database.query {
        Records.select(Records.createdByAccountId, Records.kind).where { Records.id eq id }.singleOrNull()
            ?.let { RecordOwner(it[Records.createdByAccountId], it[Records.kind]) }
    }

    suspend fun findAll(ids: List<UUID>): List<StoredRecord> = database.query { load { Records.id inList ids } }

    /** Finds only what [visibleTo] permits. */
    suspend fun search(accountId: String, kind: ItemKind, query: String, year: Int?, limit: Int): List<StoredRecord> = database.query {
        val words = searchText(query)
        val start = LikePattern.ofLiteral(words) + "%"
        load(
            change = {
                orderBy(
                    ((Records.searchText like start) or (RecordTitles.sortTitle like start)) to SortOrder.DESC,
                    RecordTitles.sortTitle to SortOrder.ASC,
                    Records.createdOrder to SortOrder.ASC,
                ).limit(limit)
            },
        ) {
            val conditions = words.split(' ').map { Records.searchText like (LikePattern("%", escapeChar = '\\') + LikePattern.ofLiteral(it) + "%") }
            conditions.fold(visibleTo(accountId) and (Records.kind eq kind)) { all, next -> all and next }
                .let { if (year == null) it else it and (Records.year eq year) }
        }
    }

    /** The only rule for what a search finds: a manual record of another account would tell what somebody else has. */
    private fun visibleTo(accountId: String): Op<Boolean> = (Records.recordSource neq Records.MANUAL) or (Records.createdByAccountId eq accountId)

    suspend fun ownPlatforms(accountId: String): List<OwnPlatform> = database.query {
        selectOwnPlatforms(accountId).map { it.second }.distinctBy { it.code }.sortedBy { it.code }
    }

    /** The oldest record is first. */
    private fun selectOwnPlatforms(accountId: String): List<Pair<UUID, OwnPlatform>> =
        GameEditions.innerJoin(Records).select(Records.id, GameEditions.ownName, GameEditions.ownCode)
            .where { Records.createdByAccountId eq accountId }
            .orderBy(Records.createdOrder to SortOrder.ASC, GameEditions.position to SortOrder.ASC)
            .mapNotNull { row -> row.toOwnPlatform()?.let { row[Records.id] to it } }

    private fun requirePlaceToday(accountId: String, now: Instant) {
        val created = Records.select(Records.id)
            .where { (Records.createdByAccountId eq accountId) and (Records.createdAt greater (now - 1.days).toSql()) }.count()
        if (created >= maxNewPerDay) {
            throw CatalogException(Kind.BUSY, "You wrote $created films, series, and games in the last 24 hours. Try again tomorrow.")
        }
    }

    /** One code is one platform in all games of an account (P-150). */
    private fun requireFreeCodes(accountId: String, data: ManualRecord, changed: UUID?) {
        val wanted = (data.details as? RecordDetails.Game)?.editions.orEmpty().mapNotNull { it.ownPlatform }
        if (wanted.isEmpty()) return
        for ((recordId, used) in selectOwnPlatforms(accountId)) {
            if (recordId != changed && wanted.any { it.code == used.code && searchText(it.name) != searchText(used.name) }) {
                throw CatalogException(Kind.TAKEN, "Your platform ${used.name} has the code ${used.code}.")
            }
        }
    }

    private fun deleteParts(id: UUID) {
        RecordTitles.deleteWhere { recordId eq id }
        RecordCredits.deleteWhere { recordId eq id }
        Seasons.deleteWhere { recordId eq id }
        GameEditions.deleteWhere { recordId eq id }
        GameParts.deleteWhere { recordId eq id }
    }

    private fun insertParts(id: UUID, data: ManualRecord) {
        RecordTitles.insert {
            it[recordId] = id
            it[language] = SHOWN_LANGUAGE
            it[title] = data.title
            it[sortTitle] = sortTitle(data.title)
        }
        when (val details = data.details) {
            is RecordDetails.Film -> insertCredits(id, details.kind, CreditRole.DIRECTOR, details.directors)
            is RecordDetails.Series -> {
                insertCredits(id, details.kind, CreditRole.CREATOR, details.creators)
                Seasons.batchInsert(details.seasons, shouldReturnGeneratedValues = false) {
                    this[Seasons.recordId] = id
                    this[Seasons.number] = it.number
                    this[Seasons.name] = it.name
                    this[Seasons.episodes] = it.episodes
                    this[Seasons.year] = it.year
                }
            }

            is RecordDetails.Game -> {
                insertCredits(id, details.kind, CreditRole.DEVELOPER, details.developers)
                insertCredits(id, details.kind, CreditRole.PUBLISHER, details.publishers)
                GameEditions.batchInsert(details.editions.withIndex(), shouldReturnGeneratedValues = false) { (index, edition) ->
                    this[GameEditions.recordId] = id
                    this[GameEditions.position] = index
                    this[GameEditions.platform] = edition.platform
                    this[GameEditions.caseFamily] = edition.case
                    this[GameEditions.ownName] = edition.ownPlatform?.name
                    this[GameEditions.ownCode] = edition.ownPlatform?.code
                }
                GameParts.batchInsert(details.parts.withIndex(), shouldReturnGeneratedValues = false) { (index, part) ->
                    this[GameParts.recordId] = id
                    this[GameParts.position] = index
                    this[GameParts.partKind] = part.kind
                    this[GameParts.name] = part.name
                }
            }
        }
    }

    private fun insertCredits(id: UUID, recordKind: ItemKind, creditRole: CreditRole, names: List<String>) {
        RecordCredits.batchInsert(names.withIndex(), shouldReturnGeneratedValues = false) { (index, name) ->
            this[RecordCredits.recordId] = id
            this[RecordCredits.kind] = recordKind
            this[RecordCredits.role] = creditRole
            this[RecordCredits.position] = index
            this[RecordCredits.name] = name
        }
    }

    /** Needs the same number of queries for each number of records. */
    private fun load(change: Query.() -> Query = { this }, condition: () -> Op<Boolean>): List<StoredRecord> {
        val rows = recordsWithTitles.selectAll().where { condition() and (RecordTitles.language eq SHOWN_LANGUAGE) }.change().toList()
        val ids = rows.map { it[Records.id] }
        if (ids.isEmpty()) return emptyList()
        val credits = RecordCredits.selectAll().where { RecordCredits.recordId inList ids }.orderBy(RecordCredits.position)
            .groupBy({ it[RecordCredits.recordId] to it[RecordCredits.role] }, { it[RecordCredits.name] })
        val seasons = Seasons.selectAll().where { Seasons.recordId inList ids }.orderBy(Seasons.number)
            .groupBy({ it[Seasons.recordId] }, { Season(it[Seasons.number], it[Seasons.name], it[Seasons.episodes], it[Seasons.year]) })
        val editions = GameEditions.selectAll().where { GameEditions.recordId inList ids }.orderBy(GameEditions.position)
            .groupBy({ it[GameEditions.recordId] }, { GameEdition(it[GameEditions.platform], it[GameEditions.caseFamily], it.toOwnPlatform()) })
        val parts = GameParts.selectAll().where { GameParts.recordId inList ids }.orderBy(GameParts.position)
            .groupBy({ it[GameParts.recordId] }, { GamePart(it[GameParts.name], it[GameParts.partKind]) })
        val keys = RecordIdentifiers.selectAll().where { RecordIdentifiers.recordId inList ids }
            .orderBy(RecordIdentifiers.keySource to SortOrder.ASC, RecordIdentifiers.key to SortOrder.ASC)
            .groupBy({ it[RecordIdentifiers.recordId] }, { ExternalKey(it[RecordIdentifiers.keySource], it[RecordIdentifiers.key]) })
        return rows.map { row ->
            val id = row[Records.id]
            fun names(role: CreditRole) = credits[id to role].orEmpty()
            val details = when (val kind = row[Records.kind]) {
                ItemKind.FILM -> RecordDetails.Film(names(CreditRole.DIRECTOR), row[Records.runtimeMinutes])
                ItemKind.SERIES -> RecordDetails.Series(names(CreditRole.CREATOR), seasons[id].orEmpty())
                ItemKind.GAME -> RecordDetails.Game(
                    names(CreditRole.DEVELOPER), names(CreditRole.PUBLISHER), editions[id].orEmpty(), parts[id].orEmpty(),
                )

                ItemKind.BOOK -> error("The table record has a $kind.")
            }
            row.toStoredRecord(details, keys[id].orEmpty())
        }
    }

    private companion object {
        /** The only language of the app (P-129). */
        const val SHOWN_LANGUAGE = "en-US"
    }
}

private fun UpdateBuilder<*>.setData(data: ManualRecord, cover: Cover?, now: Instant) {
    this[Records.updatedAt] = now.toSql()
    this[Records.originalTitle] = data.originalTitle
    this[Records.originalLanguage] = data.originalLanguage
    this[Records.year] = data.year
    this[Records.runtimeMinutes] = (data.details as? RecordDetails.Film)?.runtimeMinutes
    this[Records.coverKey] = cover?.key
    this[Records.searchText] = listOfNotNull(data.title, data.originalTitle).joinToString(" ", transform = ::searchText)
}

private fun ResultRow.toOwnPlatform(): OwnPlatform? = this[GameEditions.ownName]?.let { name ->
    OwnPlatform(name, checkNotNull(this[GameEditions.ownCode]))
}

private fun ResultRow.toStoredRecord(details: RecordDetails, keys: List<ExternalKey>) = StoredRecord(
    id = this[Records.id].toString(),
    data = ManualRecord(
        title = this[RecordTitles.title],
        originalTitle = this[Records.originalTitle],
        originalLanguage = this[Records.originalLanguage],
        year = this[Records.year],
        details = details,
    ),
    cover = if (this[Records.coverKey] == null) null else toCover(),
    isManual = this[Records.recordSource] == Records.MANUAL,
    externalKeys = keys,
)
