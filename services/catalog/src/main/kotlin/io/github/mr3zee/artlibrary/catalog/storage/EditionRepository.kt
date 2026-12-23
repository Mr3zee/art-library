package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.catalog.core.Cover
import io.github.mr3zee.artlibrary.catalog.core.Edition
import io.github.mr3zee.artlibrary.catalog.core.EditionData
import io.github.mr3zee.artlibrary.catalog.core.EditionSource
import io.github.mr3zee.artlibrary.catalog.core.SourceEdition
import io.github.mr3zee.artlibrary.catalog.core.noCover
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import org.jetbrains.exposed.v1.core.JoinType
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.nextLongVal
import org.jetbrains.exposed.v1.core.statements.UpdateBuilder
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import java.util.UUID

/** @property missingCoverUrl the address of the cover when the source has a cover and the catalog doesn't */
internal data class StoredEdition(val edition: Edition, val missingCoverUrl: String?)

/** @property accountId `null` for an edition from a source */
internal data class Creator(val accountId: String?)

internal class EditionRepository(private val database: ServiceDatabase) {
    private val editionsWithCovers = Editions.leftJoin(Covers)

    /** Finds an edition from a source: the preferred source first, then the oldest edition. */
    suspend fun findByIsbn(isbn13: String): StoredEdition? = database.query {
        editionsWithCovers.join(EditionIsbns, JoinType.INNER, Editions.id, EditionIsbns.editionId)
            .selectAll()
            .where { EditionIsbns.isbn13 eq isbn13 }
            .orderBy(Editions.createdOrder)
            .map { it.toStoredEdition() }
            .minByOrNull { it.edition.source }
    }

    /** Finds the editions with the rules of [findByIsbn]. An ISBN without an edition is absent from the result. */
    suspend fun findAllByIsbn(isbns: List<String>): Map<String, StoredEdition> = database.query {
        editionsWithCovers.join(EditionIsbns, JoinType.INNER, Editions.id, EditionIsbns.editionId)
            .selectAll()
            .where { EditionIsbns.isbn13 inList isbns }
            .orderBy(Editions.createdOrder)
            .groupBy({ it[EditionIsbns.isbn13] }, { it.toStoredEdition() })
            .mapValues { (_, editions) -> editions.minBy { it.edition.source } }
    }

    suspend fun findByKey(source: EditionSource, key: String): StoredEdition? =
        database.query { selectByKey(source, key) ?: selectByAlias(source, key) }

    suspend fun findAll(ids: List<UUID>): List<Edition> = database.query {
        editionsWithCovers.selectAll().where { Editions.id inList ids }.map { it.toStoredEdition().edition }
    }

    suspend fun findCreator(id: UUID): Creator? = database.query {
        Editions.select(Editions.createdByAccountId).where { Editions.id eq id }.singleOrNull()
            ?.let { Creator(it[Editions.createdByAccountId]) }
    }

    /**
     * Stores the edition and its work. When another call stored one of them first, the stored values stay.
     * A known edition gets the ISBNs that it doesn't have yet.
     *
     * @param requestedKey the key in the request to the source. It differs from the key of the edition when the
     * source merged two editions. [findByKey] finds the edition with both keys.
     */
    suspend fun store(edition: SourceEdition, requestedKey: String = edition.key): StoredEdition = database.write {
        Works.insertIgnore {
            it[id] = UUID.randomUUID()
            it[bookSource] = edition.source.name
            it[sourceKey] = edition.workKey
            it[title] = edition.workTitle
            it[authors] = edition.data.authors
        }
        val storedWorkId = Works.select(Works.id)
            .where { (Works.bookSource eq edition.source.name) and (Works.sourceKey eq edition.workKey) }
            .single()[Works.id]
        Editions.insertIgnore {
            it[id] = UUID.randomUUID()
            it[workId] = storedWorkId
            it[bookSource] = edition.source.name
            it[sourceKey] = edition.key
            it[sourceCoverUrl] = edition.coverUrl
            it.setData(edition.data)
        }
        val stored = checkNotNull(selectByKey(edition.source, edition.key))
        for (isbn in edition.isbns) {
            EditionIsbns.insertIgnore {
                it[isbn13] = isbn
                it[editionId] = UUID.fromString(stored.edition.id)
            }
        }
        if (requestedKey != edition.key) {
            EditionAliases.insertIgnore {
                it[bookSource] = edition.source.name
                it[sourceKey] = requestedKey
                it[editionId] = UUID.fromString(stored.edition.id)
            }
        }
        stored
    }

    /** The clients of the jobs with this edition see a change. */
    suspend fun setCover(editionId: String, key: String) {
        val id = UUID.fromString(editionId)
        database.write {
            lockIsbnBatches()
            // A deletion of an account can have removed the same image. The next lookup downloads it again.
            if (!shareCover(key)) return@write
            Editions.update({ Editions.id eq id }) { it[coverKey] = key }
            IsbnBatchItems.update({ IsbnBatchItems.editionId eq id }) { it[version] = versions.nextLongVal() }
        }
    }

    suspend fun createManual(accountId: String, data: EditionData, cover: Cover?): Edition = database.write {
        requireAccount(accountId)
        cover?.let { requireCover(it.key) }
        val editionId = UUID.randomUUID()
        val newWorkId = UUID.randomUUID()
        Works.insert {
            it[id] = newWorkId
            it[bookSource] = EditionSource.MANUAL.name
            it[sourceKey] = editionId.toString()
            it[title] = data.title
            it[authors] = data.authors
        }
        Editions.insert {
            it[id] = editionId
            it[workId] = newWorkId
            it[bookSource] = EditionSource.MANUAL.name
            it[sourceKey] = editionId.toString()
            it[createdByAccountId] = accountId
            it[coverKey] = cover?.key
            it.setData(data)
        }
        selectById(editionId)
    }

    suspend fun updateManual(id: UUID, accountId: String, data: EditionData, cover: Cover?): Edition = database.write {
        requireAccount(accountId)
        cover?.let { requireCover(it.key) }
        Editions.update({ Editions.id eq id }) {
            it[coverKey] = cover?.key
            it.setData(data)
        }
        Works.update({ (Works.bookSource eq EditionSource.MANUAL.name) and (Works.sourceKey eq id.toString()) }) {
            it[title] = data.title
            it[authors] = data.authors
        }
        selectById(id)
    }

    /** The cover stays until the transaction ends. Returns `false` when it doesn't exist. */
    private fun JdbcTransaction.shareCover(key: String): Boolean {
        shareCovers()
        return Covers.select(Covers.key).where { Covers.key eq key }.any()
    }

    private fun JdbcTransaction.requireCover(key: String) {
        if (!shareCover(key)) noCover()
    }

    private fun selectById(id: UUID): Edition =
        editionsWithCovers.selectAll().where { Editions.id eq id }.single().toStoredEdition().edition

    private fun selectByKey(source: EditionSource, key: String): StoredEdition? =
        editionsWithCovers.selectAll()
            .where { (Editions.bookSource eq source.name) and (Editions.sourceKey eq key) }
            .singleOrNull()?.toStoredEdition()

    private fun selectByAlias(source: EditionSource, key: String): StoredEdition? =
        editionsWithCovers.join(EditionAliases, JoinType.INNER, Editions.id, EditionAliases.editionId)
            .selectAll()
            .where { (EditionAliases.bookSource eq source.name) and (EditionAliases.sourceKey eq key) }
            .singleOrNull()?.toStoredEdition()
}

private fun UpdateBuilder<*>.setData(data: EditionData) {
    this[Editions.isbn13] = data.isbn13
    this[Editions.title] = data.title
    this[Editions.subtitle] = data.subtitle
    this[Editions.authors] = data.authors
    this[Editions.publisher] = data.publisher
    this[Editions.publishDate] = data.publishDate
    this[Editions.pageCount] = data.pageCount
    this[Editions.heightMm] = data.heightMm
    this[Editions.widthMm] = data.widthMm
    this[Editions.thicknessMm] = data.thicknessMm
    this[Editions.language] = data.language
}

internal fun ResultRow.toStoredEdition(): StoredEdition {
    val cover = if (this[Editions.coverKey] == null) null else toCover()
    val edition = Edition(
        id = this[Editions.id].toString(),
        workId = this[Editions.workId].toString(),
        source = EditionSource.valueOf(this[Editions.bookSource]),
        sourceKey = this[Editions.sourceKey],
        data = EditionData(
            title = this[Editions.title],
            subtitle = this[Editions.subtitle],
            authors = this[Editions.authors],
            publisher = this[Editions.publisher],
            publishDate = this[Editions.publishDate],
            pageCount = this[Editions.pageCount],
            language = this[Editions.language],
            heightMm = this[Editions.heightMm],
            widthMm = this[Editions.widthMm],
            thicknessMm = this[Editions.thicknessMm],
            isbn13 = this[Editions.isbn13],
        ),
        cover = cover,
    )
    return StoredEdition(edition, missingCoverUrl = this[Editions.sourceCoverUrl].takeIf { cover == null })
}
