package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.catalog.core.Candidate
import io.github.mr3zee.artlibrary.catalog.core.EditionSource
import io.github.mr3zee.artlibrary.catalog.core.SourceEdition
import io.github.mr3zee.artlibrary.domain.Isbn13
import java.io.IOException

/** An open database of books. Each function throws an [IOException] when the source doesn't answer. */
internal interface BookSource {
    val source: EditionSource

    /** The name for the user. */
    val name: String

    /** Returns `null` when the source has no edition with [isbn]. */
    suspend fun findByIsbn(isbn: Isbn13): SourceEdition?

    /** Returns `null` when the source has no edition with [key]. The edition can have another key after a merge. */
    suspend fun findByKey(key: String): SourceEdition?

    /** Returns at most [limit] editions, best match first. */
    suspend fun search(words: String, limit: Int): List<Candidate>
}

/** The source answered, but not with the expected data. */
internal class SourceException(message: String, cause: Throwable? = null) : IOException(message, cause)
