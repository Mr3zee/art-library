package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ManualRecord

/**
 * A film, a series, or a game of the catalog.
 *
 * @property externalKeys empty for a manual record
 */
internal data class StoredRecord(
    val id: String,
    val data: ManualRecord,
    val cover: Cover?,
    val isManual: Boolean,
    val externalKeys: List<ExternalKey>,
)

/** The key of a record in an outside database. [source] is a neutral name, for example `imdb`. */
internal data class ExternalKey(val source: String, val key: String)

/** A search result of a source. */
internal data class RecordCandidate(val key: ExternalKey, val title: String, val year: Int?, val people: List<String>)

/**
 * A film, a series, or a game as a source returns it.
 *
 * @property key the key at the source itself
 * @property otherKeys the keys in other databases, for a match with the entries of an import
 */
internal data class SourceRecord(
    val kind: ItemKind,
    val key: ExternalKey,
    val otherKeys: Set<ExternalKey>,
    val data: ManualRecord,
    val coverUrl: String?,
)
