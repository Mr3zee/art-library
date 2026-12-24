package io.github.mr3zee.artlibrary.client.records

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordSearchResponse
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.RecordLimits
import io.github.mr3zee.artlibrary.domain.proposePlatformCode

/**
 * Finds and creates films, series, and games. No function adds a record to the library. [BooksApi.uploadCover] stores the poster of a record.
 *
 * Each function fails with [ApiErrorCode.NOT_FOUND] when this release doesn't have the wing of the kind, and with
 * [ApiErrorCode.TOO_MANY_REQUESTS] after too many calls.
 */
interface RecordsApi {
    /**
     * Searches the own records by hand and the records from sources, without case, accents, and punctuation. The titles that start with
     * [query] are first. The function doesn't find a record by hand of another user.
     *
     * @param year only the records of this year
     * @param limit 1 to [BookLimits.SEARCH_MAX_RESULTS]
     */
    suspend fun search(
        kind: ItemKind, query: String, year: Int? = null, limit: Int = BookLimits.SEARCH_DEFAULT_RESULTS,
    ): RecordSearchResponse

    /** Fails with [ApiErrorCode.NOT_FOUND] for an unknown ID. */
    suspend fun get(recordId: String): MediaRecord

    /**
     * Fails with [ApiErrorCode.PLATFORM_CODE_USED] when another own platform of the user has a code of the game, with
     * [ApiErrorCode.COVER_NOT_FOUND], and with [ApiErrorCode.TOO_MANY_REQUESTS] after [RecordLimits.MAX_NEW_RECORDS_PER_DAY]
     * new records in 24 hours.
     */
    suspend fun createManual(request: ManualRecordRequest): MediaRecord

    /** Replaces all values except for the kind. Only the account that created the record can change it. */
    suspend fun updateManual(recordId: String, request: ManualRecordRequest): MediaRecord

    /** Returns the platforms that the user named in their games. [proposePlatformCode] needs their codes. */
    suspend fun ownPlatforms(): List<OwnPlatform>
}
