package io.github.mr3zee.artlibrary.catalog.core

/** In the order of preference for a lookup. The database has the names. */
internal enum class EditionSource { OPEN_LIBRARY, GOOGLE_BOOKS, MANUAL }

/** The metadata that a source has or that a user types. A property is `null` when the value isn't known. */
internal data class EditionData(
    val title: String,
    val subtitle: String? = null,
    val authors: List<String> = emptyList(),
    val publisher: String? = null,
    val publishDate: String? = null,
    val pageCount: Int? = null,
    val language: String? = null,
    val heightMm: Int? = null,
    val widthMm: Int? = null,
    val thicknessMm: Int? = null,
    val isbn13: String? = null,
)

internal data class Edition(
    val id: String,
    val workId: String,
    val source: EditionSource,
    val sourceKey: String,
    val data: EditionData,
    val cover: Cover?,
)

internal data class Cover(
    val key: String,
    val contentType: String,
    val width: Int,
    val height: Int,
    val dominantColors: List<String>,
)

/** An edition as a source returns it. */
internal data class SourceEdition(
    val source: EditionSource,
    val key: String,
    val workKey: String,
    val workTitle: String,
    val data: EditionData,
    /** All ISBNs of the edition. [EditionData.isbn13] is one of them. */
    val isbns: Set<String>,
    val coverUrl: String?,
)

internal data class Candidate(
    val source: EditionSource,
    val sourceKey: String,
    val title: String,
    val authors: List<String>,
    val publishYear: Int?,
    val isbn13: String?,
    val publisher: String?,
)
