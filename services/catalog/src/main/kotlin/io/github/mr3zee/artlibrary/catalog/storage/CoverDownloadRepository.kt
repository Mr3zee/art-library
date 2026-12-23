package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greaterEq
import org.jetbrains.exposed.v1.core.plus
import org.jetbrains.exposed.v1.jdbc.batchInsert
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import java.util.UUID

/** The queue of the editions whose cover the service downloads in the background. */
internal class CoverDownloadRepository(private val database: ServiceDatabase) {
    /** An edition that waits already keeps its place. */
    suspend fun add(editionIds: List<UUID>) {
        if (editionIds.isEmpty()) return
        database.write { insertCoverDownloads(editionIds) }
    }

    suspend fun next(): StoredEdition? = database.query {
        CoverDownloads.innerJoin(Editions).leftJoin(Covers).selectAll()
            .orderBy(CoverDownloads.attempts to SortOrder.ASC, CoverDownloads.createdOrder to SortOrder.ASC)
            .limit(1).singleOrNull()?.toStoredEdition()
    }

    suspend fun remove(editionId: UUID) {
        database.write { CoverDownloads.deleteWhere { CoverDownloads.editionId eq editionId } }
    }

    /** Counts a failed attempt. The edition leaves the queue after [maxAttempts]. */
    suspend fun fail(editionId: UUID, maxAttempts: Int) {
        database.write {
            CoverDownloads.update({ CoverDownloads.editionId eq editionId }) { it[attempts] = attempts + 1 }
            CoverDownloads.deleteWhere { attempts greaterEq maxAttempts }
        }
    }
}

/** Call it in a transaction. Two transactions insert in the same order, so they can't block each other. */
internal fun insertCoverDownloads(editionIds: List<UUID>) {
    CoverDownloads.batchInsert(editionIds.sorted(), ignore = true, shouldReturnGeneratedValues = false) {
        this[CoverDownloads.editionId] = it
    }
}
