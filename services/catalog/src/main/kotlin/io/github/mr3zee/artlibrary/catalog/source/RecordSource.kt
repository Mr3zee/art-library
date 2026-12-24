package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.catalog.core.RecordCandidate
import io.github.mr3zee.artlibrary.catalog.core.SourceRecord
import io.github.mr3zee.artlibrary.domain.ItemKind
import java.io.IOException

/**
 * An outside database that the catalog reads. Each kind of record has its own sources: [BookSource] and [MediaSource].
 *
 * Each function throws an [IOException] when the source doesn't answer. An adapter sends its requests only with [SourceHttp], which checks each
 * address.
 *
 * @param Found a search result
 * @param Complete a record with all values that the source has
 */
internal interface RecordSource<out Found, out Complete> {
    /** The name for the user. */
    val name: String

    /** Returns at most [limit] results, best match first. */
    suspend fun search(words: String, limit: Int): List<Found>

    /** Returns `null` when the source has no record with [key]. The record can have another key after a merge. */
    suspend fun findByKey(key: String): Complete?
}

/** A source of films, of series, or of games. A database with two kinds has one object for each. */
internal interface MediaSource : RecordSource<RecordCandidate, SourceRecord> {
    val kind: ItemKind
}
