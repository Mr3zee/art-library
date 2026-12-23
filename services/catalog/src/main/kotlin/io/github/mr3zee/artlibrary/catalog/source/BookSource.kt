package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.catalog.core.Answer
import io.github.mr3zee.artlibrary.catalog.core.Candidate
import io.github.mr3zee.artlibrary.catalog.core.EditionSource
import io.github.mr3zee.artlibrary.catalog.core.SourceEdition
import io.github.mr3zee.artlibrary.common.SafeMessage
import io.github.mr3zee.artlibrary.domain.Isbn13
import java.io.IOException
import kotlin.time.Duration

/** An open database of books. Each function throws an [IOException] when the source doesn't answer. */
internal interface BookSource {
    val source: EditionSource

    /** The name for the user. */
    val name: String

    /** Returns `null` when the source has no edition with [isbn], also when its answer is an edition without [isbn]. */
    suspend fun findByIsbn(isbn: Isbn13): SourceEdition?

    /** The largest number of ISBNs for [findAllByIsbn]. It can change. */
    val batchSize: Int

    /** The pause of a job in the background after a call of [findAllByIsbn]. */
    val batchPause: Duration

    /**
     * Returns an answer with the meaning of [findByIsbn] for each ISBN. [Answer.Unavailable] is a record that the catalog
     * can't read.
     *
     * Throws a [BatchNotSupportedException] when the caller must use the new [batchSize].
     */
    suspend fun findAllByIsbn(isbns: List<Isbn13>): Map<Isbn13, Answer<SourceEdition?>>

    /** Returns `null` when the source has no edition with [key]. The edition can have another key after a merge. */
    suspend fun findByKey(key: String): SourceEdition?

    /** Returns at most [limit] editions, best match first. */
    suspend fun search(words: String, limit: Int): List<Candidate>
}

/** The source answered, but not with the expected data. The log shows the message, so it has no ISBN and no address. */
internal open class SourceException(message: String, cause: Throwable? = null) : IOException(message, cause), SafeMessage

/** Another try gives the same result: the content is too large, or the address isn't allowed. */
internal class SourceRejectedException(message: String, cause: Throwable? = null) : SourceException(message, cause)

/** The source has no request for several ISBNs any more. [BookSource.batchSize] is 1 then. */
internal class BatchNotSupportedException(message: String) : SourceException(message)

/** @property retryAfter the pause that the source asks for */
internal class SourceStatusException(val status: Int, val retryAfter: Duration?) :
    SourceException("The answer has the status $status")
