package io.github.mr3zee.artlibrary.gateway.export

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.CoverHeader
import io.github.mr3zee.artlibrary.catalog.v1.ListManualRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListManualRecordsResponse
import io.github.mr3zee.artlibrary.catalog.v1.ListUploadedCoversRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListUploadedCoversResponse
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.UploadedCover
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.CustomStatuses
import io.github.mr3zee.artlibrary.library.v1.GetLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.GetLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharingSettingsResponse
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.OpenedWing
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.SharingSettings
import io.github.mr3zee.artlibrary.library.v1.SharingSwitches
import io.github.mr3zee.artlibrary.library.v1.Shelf
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.io.bytestring.ByteString

internal const val CANARY = "Canary"
internal val pictureKey = "ab".repeat(32)

/**
 * An account with one empty room and one picture.
 *
 * @param asked gets each account ID that a service gets
 */
internal class ExportFakes(private val asked: MutableList<String> = mutableListOf()) {
    inner class Sharing : SharingService by unused() {
        override suspend fun getSharingSettings(message: GetSharingSettingsRequest): GetSharingSettingsResponse {
            asked += message.accountId
            return GetSharingSettingsResponse {
                settings = SharingSettings {
                    switches = SharingSwitches {}
                    wings = listOf(
                        OpenedWing {
                            wing = Wing.BOOKS
                            shared = true
                        },
                    )
                }
            }
        }
    }

    inner class Library : LibraryService by unused() {
        override suspend fun getLibrary(message: GetLibraryRequest): GetLibraryResponse {
            asked += message.accountId
            return GetLibraryResponse {
                accountId = message.accountId
                customStatuses = CustomStatuses {}
                shelves = listOf(
                    Shelf {
                        id = "shelf-1"
                        name = "$CANARY shelf"
                    },
                )
            }
        }
    }

    inner class Catalog(private val size: Long = 6, private val picture: Flow<ReadCoverResponse> = pictureOf("abc", "def")) :
        CatalogService by unused() {
        override suspend fun listUploadedCovers(message: ListUploadedCoversRequest): ListUploadedCoversResponse {
            asked += message.accountId
            return ListUploadedCoversResponse {
                covers = listOf(
                    UploadedCover {
                        key = pictureKey
                        bytes = size
                    },
                )
            }
        }

        override suspend fun listManualRecords(message: ListManualRecordsRequest): ListManualRecordsResponse {
            asked += message.accountId
            return ListManualRecordsResponse {}
        }

        override fun readCover(message: ReadCoverRequest): Flow<ReadCoverResponse> = picture
    }
}

internal fun pictureOf(vararg parts: String): Flow<ReadCoverResponse> = flow {
    emit(
        ReadCoverResponse {
            part = ReadCoverResponse.Part.Header(
                CoverHeader {
                    contentType = "image/jpeg"
                    totalBytes = parts.sumOf { it.length }.toLong()
                },
            )
        },
    )
    for (text in parts) emit(ReadCoverResponse { part = ReadCoverResponse.Part.Chunk(ByteString(*text.encodeToByteArray())) })
}
