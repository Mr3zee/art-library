package io.github.mr3zee.artlibrary.gateway.export

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.export.ArchiveImportRun
import io.github.mr3zee.artlibrary.api.export.ArchiveImportedBook
import io.github.mr3zee.artlibrary.api.export.ArchiveKey
import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.catalog.v1.CoverSize
import io.github.mr3zee.artlibrary.catalog.v1.ListManualRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListUploadedCoversRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.UploadedCover
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.gateway.AnswerLimits
import io.github.mr3zee.artlibrary.gateway.Backends
import io.github.mr3zee.artlibrary.gateway.friends.toApi
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.grpcStream
import io.github.mr3zee.artlibrary.gateway.library.OwnLibrary
import io.github.mr3zee.artlibrary.gateway.library.editions
import io.github.mr3zee.artlibrary.gateway.library.readOwnLibrary
import io.github.mr3zee.artlibrary.gateway.library.records
import io.github.mr3zee.artlibrary.gateway.records.toApi
import io.github.mr3zee.artlibrary.library.v1.GetSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.sync.v1.ListRunsRequest
import io.github.mr3zee.artlibrary.sync.v1.ReadEntriesRequest
import io.github.mr3zee.artlibrary.sync.v1.invoke

/**
 * Everything that the services have about one account, for its export. Each call has [accountId], and no function takes another account.
 *
 * @param accountId the account of the session
 */
internal class OwnerData(private val backends: Backends, private val accountId: String, private val libraryAnswers: AnswerLimits) {
    suspend fun sharing(): SharingSettings {
        val account = accountId
        return grpcCall { backends.sharing.getSharingSettings(GetSharingSettingsRequest { accountId = account }) }.settings.toApi()
    }

    /** Only the covers that the owner uploaded. */
    suspend fun covers(): List<UploadedCover> {
        val account = accountId
        return grpcCall { backends.catalog.listUploadedCovers(ListUploadedCoversRequest { accountId = account }) }.covers
    }

    /** The memory of the library is free after [use], so [use] must not wait for the browser. */
    suspend fun useLibrary(wing: Wing, use: (OwnLibrary) -> Unit) = libraryAnswers.withAnswerOf(accountId) {
        use(readOwnLibrary(backends.library, backends.catalog, backends.records, accountId, wing))
    }

    /** The records that the owner typed by hand, without the ones in [used]. */
    suspend fun typedRecords(used: Set<String>): Pair<List<BookEdition>, List<MediaRecord>> {
        val account = accountId
        val ids = grpcCall { backends.catalog.listManualRecords(ListManualRecordsRequest { accountId = account }) }.recordIds - used
        // Each service ignores the IDs of the other one.
        return backends.catalog.editions(ids).sortedBy { it.id } to backends.records.records(ids).map { it.toApi() }.sortedBy { it.id }
    }

    /** The files that the owner imported from other book services. */
    suspend fun importRuns(): List<ArchiveImportRun> {
        val account = accountId
        return grpcCall { backends.imports.listRuns(ListRunsRequest { accountId = account }) }.runs.map { it.toArchive() }
    }

    /** The books of [importRuns], also the ones that aren't in the room. */
    suspend fun readImportedBooks(use: suspend (ArchiveImportedBook) -> Unit) {
        val account = accountId
        grpcStream(backends.imports.readEntries(ReadEntriesRequest { accountId = account })) { next ->
            while (true) use((next() ?: break).entry.toArchive())
        }
    }

    /** @param cover from [covers]. A cover that another account uploaded can't be one. */
    suspend fun readCover(cover: UploadedCover, write: suspend (ByteArray) -> Unit) {
        val request = ReadCoverRequest {
            coverKey = cover.key
            size = CoverSize.LARGE
        }
        grpcStream(backends.catalog.readCover(request)) { next ->
            check(next()?.part is ReadCoverResponse.Part.Header) { "The first message of a cover isn't the header." }
            while (true) {
                val part = (next() ?: break).part as? ReadCoverResponse.Part.Chunk ?: error("A cover has a message without a chunk.")
                write(part.value.toByteArray())
            }
        }
    }
}

/** The keys of the records at outside sources. */
internal val OwnLibrary.keys: Map<String, List<ArchiveKey>>
    get() = records.associate { record -> record.id to record.externalKeys.map { ArchiveKey(it.source, it.key) } }
