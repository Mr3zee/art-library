package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.domain.Wing

/** What the friends of the signed-in account see. */
interface SharingApi {
    suspend fun getSharing(): SharingSettings

    /** Replaces all switches and sets [SharingSettings.reviewed]. The revision of the library stays. */
    suspend fun setSwitches(switches: SharingSwitches): SharingSettings

    /** Opens an own room for all friends, or closes it. [SharingSettings.reviewed] and the revision of the library stay. */
    suspend fun setWingShared(wing: Wing, isShared: Boolean): SharingSettings

    /** Ends [SharingSettings.friendsLetter]. A second call changes nothing. */
    suspend fun removeFriendsLetter(): SharingSettings

    /** Hides an item from all friends, or shows it again. The rules of `LibraryApi` for a change apply. */
    suspend fun setHidden(itemId: String, hidden: Boolean): LibraryChange
}
