package io.github.mr3zee.artlibrary.library.grpc

import io.github.mr3zee.artlibrary.library.v1.GetSharedItemRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharingSettingsResponse
import io.github.mr3zee.artlibrary.library.v1.SetItemHiddenRequest
import io.github.mr3zee.artlibrary.library.v1.SetItemHiddenResponse
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.UpdateSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateSharingSettingsResponse

internal class SharingServiceImpl : SharingService {
    override suspend fun getSharingSettings(message: GetSharingSettingsRequest): GetSharingSettingsResponse =
        notImplementedYet("GetSharingSettings")

    override suspend fun updateSharingSettings(message: UpdateSharingSettingsRequest): UpdateSharingSettingsResponse =
        notImplementedYet("UpdateSharingSettings")

    override suspend fun setItemHidden(message: SetItemHiddenRequest): SetItemHiddenResponse =
        notImplementedYet("SetItemHidden")

    override suspend fun getSharedLibrary(message: GetSharedLibraryRequest): GetSharedLibraryResponse =
        notImplementedYet("GetSharedLibrary")

    override suspend fun getSharedItem(message: GetSharedItemRequest): GetSharedItemResponse =
        notImplementedYet("GetSharedItem")

    override suspend fun getSharingCounter(message: GetSharingCounterRequest): GetSharingCounterResponse =
        notImplementedYet("GetSharingCounter")
}
