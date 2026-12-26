package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.FriendCondition
import io.github.mr3zee.artlibrary.api.friends.FriendInvite
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.VisitPage
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.WingSharing
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.friends.FriendsApi
import io.github.mr3zee.artlibrary.client.friends.SharingApi
import io.github.mr3zee.artlibrary.client.friends.VisitApi
import io.github.mr3zee.artlibrary.domain.Wing

internal class MemoryFriendsApi(
    private val state: MemoryState,
    private val friends: MemoryFriends,
    private val call: MemoryCalls,
    private val isFailing: () -> Boolean,
) : FriendsApi {
    private suspend fun change(action: MemoryFriends.(accountId: String) -> Unit): Friends = call {
        if (isFailing()) fail(503, ApiErrorCode.SERVICE_UNAVAILABLE, "The friends don't answer.")
        val accountId = state.session().account.id
        friends.action(accountId)
        friends.view(accountId)
    }

    override suspend fun getFriends(): Friends = change {}

    override suspend fun sendRequest(address: String, invite: InviteTicket?): Friends = change {
        sendRequest(it, address, invite)
    }

    override suspend fun cancelRequest(requestId: String): Friends = change { cancelRequest(it, requestId) }

    override suspend fun acceptLetter(letterId: String, confirmedKeyId: String?): Friends = change {
        acceptLetter(it, letterId, confirmedKeyId)
    }

    override suspend fun declineLetter(letterId: String): Friends = change { declineLetter(it, letterId) }

    override suspend fun removeFriend(friendId: String): Friends = change { removeFriend(it, friendId) }

    override suspend fun confirmNewLock(id: String, confirmedKeyId: String): Friends = change {
        confirmNewLock(it, id, confirmedKeyId)
    }

    override suspend fun createInvite(): FriendInvite = call { friends.createInvite(state.session().account.id) }

    override suspend fun revokeInvite(inviteId: String): Friends = change { revokeInvite(it, inviteId) }

    override suspend fun addBlock(target: BlockTarget): Friends = change { addBlock(it, target) }

    override suspend fun removeBlock(blockId: String): Friends = change { removeBlock(it, blockId) }
}

internal class MemoryVisitApi(
    private val state: MemoryState,
    private val friends: MemoryFriends,
    private val call: MemoryCalls,
    private val openWings: Set<Wing>,
) : VisitApi {
    override suspend fun firstPage(friendId: String, wing: Wing, knownVersion: String?): VisitPage = call {
        val library = read(friendId, wing)
        val version = library.version()
        if (version == knownVersion) VisitPage(version) else library.page(friendId, version, MemoryPlace())
    }

    override suspend fun nextPage(friendId: String, wing: Wing, page: String): VisitPage = call {
        val library = read(friendId, wing)
        val domain = friends.records.first { it.id == friendId }.address.domain
        if (domain != null && friends.instances.changesNow(domain)) changed()
        val version = library.version()
        val place = MemoryPlace.parse(page, state.session().account.id, friendId, wing, version) ?: changed()
        library.page(friendId, version, place)
    }

    override suspend fun copyCover(friendId: String, itemId: String): RecordCover = call {
        val items = try {
            Wing.entries.flatMap { read(friendId, it).items }
        } catch (e: GatewayException) {
            when (e.error?.code) {
                ApiErrorCode.NOT_FRIENDS -> noCover()
                ApiErrorCode.FRIEND_INCOMPATIBLE, ApiErrorCode.FRIEND_LOCK_CHECK, ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE -> offline()
                else -> throw e
            }
        }
        val cover = items.find { it.id == itemId }?.record?.cover ?: noCover()
        val key = "cover-${cover.largeUrl.hashCode().toUInt().toString(16)}"
        // The demo has some covers only as an address on the internet, and the export must not load them.
        if (cover.largeUrl.startsWith("data:")) state.uploads.getOrPut(state.session().account.id, ::mutableSetOf) += key
        state.covers.getOrPut(key) {
            RecordCover(key, cover.largeUrl, cover.width, cover.height, cover.dominantColors, cover.smallUrl, cover.mediumUrl)
        }
    }

    private fun noCover(): Nothing = notFound("This cover doesn't exist.")

    private fun VisitedLibrary.page(friendId: String, version: String, place: MemoryPlace): VisitPage =
        page(version, place) { it.toText(state.session().account.id, friendId, wing, version) }

    private fun changed(): Nothing =
        conflict(ApiErrorCode.FRIEND_LIBRARY_CHANGED, "This library changed during the visit. Open it again.")

    /** Checks the friendship for each page. The other instance never hears of a wing that this one doesn't have. */
    private fun read(friendId: String, wing: Wing): VisitedLibrary {
        val accountId = state.session().account.id
        friends.update()
        val record = friends.records.find { it.accountId == accountId && it.id == friendId }
            ?.takeIf { it.state == FriendshipState.ACTIVE } ?: notFriends()
        val rooms = if (record.address.domain == null) {
            if (friends.condition(record) == FriendCondition.PAUSED) paused()
            state.roomsForFriends(state.accounts.getValue(record.address.userName), friends)
        } else {
            readRemote(record)
        }
        val library = rooms.only(openWings).room(wing)
        library.checkLimits()
        record.displayName = library.ownerDisplayName
        return library
    }

    private fun readRemote(record: FriendRecord): RoomsForFriends {
        // This instance asks the other one when only the last answer closed the door.
        val condition = friends.condition(record)
        val isClosedHere = condition == FriendCondition.NEW_LOCK ||
            condition == FriendCondition.PAUSED && !record.isPausedByPeer ||
            !friends.isAllowed(record.accountId, checkNotNull(record.address.domain))
        if (isClosedHere) paused()
        return when (val answer = friends.instances.read(record)) {
            is SimulatedInstances.Answer.Rooms -> {
                record.isNotAvailable = false
                record.isPausedByPeer = false
                answer.rooms
            }

            SimulatedInstances.Answer.NotFriends -> {
                record.isNotAvailable = true
                record.isPausedByPeer = false
                notFriends()
            }

            SimulatedInstances.Answer.Paused -> {
                record.isPausedByPeer = true
                paused()
            }

            SimulatedInstances.Answer.Offline -> offline()
            SimulatedInstances.Answer.TooLarge -> tooLarge()
            SimulatedInstances.Answer.LockCheck ->
                conflict(ApiErrorCode.FRIEND_LOCK_CHECK, "The lock of this library is being checked. Try again later.")

            SimulatedInstances.Answer.Incompatible -> conflict(
                ApiErrorCode.FRIEND_INCOMPATIBLE,
                "This library speaks an older language. Its administrator must update it.",
            )
        }
    }

    private fun notFriends(): Nothing = fail(404, ApiErrorCode.NOT_FRIENDS, "This door doesn't open.")

    private fun paused(): Nothing = conflict(ApiErrorCode.FRIEND_PAUSED, "This library isn't open at the moment.")

    private fun offline(): Nothing = fail(503, ApiErrorCode.FRIEND_OFFLINE, "Nobody answers the door. Try again later.")
}

/** The limits of `artlibrary.federation.v1`. They count only the visible data, also for a friend on this instance. */
private fun VisitedLibrary.checkLimits() {
    if (shelves.size > 2_000 || items.size > 200_000 || customStatuses.size > 100 || items.any { it.reads.size > 1_000 }) tooLarge()
}

private fun tooLarge(): Nothing = conflict(ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE, "This library is too large for a visit.")

/** Depends on all data that the visitor sees, and on nothing else. */
private fun VisitedLibrary.version(): String =
    listOf(items, shelves, cart, customStatuses, ownerDisplayName, wing, wings).joinToString("-") { it.hashCode().toUInt().toString(16) }

internal class MemorySharingApi(
    private val state: MemoryState,
    private val friends: MemoryFriends,
    private val call: MemoryCalls,
) : SharingApi {
    override suspend fun getSharing(): SharingSettings = call { settings(state.session()) }

    override suspend fun setSwitches(switches: SharingSwitches): SharingSettings = call {
        val session = state.session()
        session.failIfAsked()
        friends.switches[session.account.id] = switches
        settings(session)
    }

    override suspend fun setWingShared(wing: Wing, isShared: Boolean): SharingSettings = call {
        val session = state.session()
        session.failIfAsked()
        session.wing(wing).isShared = isShared
        settings(session)
    }

    override suspend fun removeFriendsLetter(): SharingSettings = call {
        val session = state.session()
        friends.friendsLetters -= session.account.id
        settings(session)
    }

    override suspend fun setHidden(itemId: String, hidden: Boolean): LibraryChange = call {
        val account = state.session()
        val session = account.wings.find { wing -> (wing.library.items + wing.library.crate.map { it.item }).any { it.id == itemId } }
            ?: notFound("This book isn't in your library.")
        val item = session.library.item(itemId)
        item.checkNotInCrate()
        session.apply(MemoryChange(items = listOf(item.copy(hidden = hidden))))
    }

    private fun settings(account: MemoryAccount) = SharingSettings(
        switches = friends.switches[account.account.id] ?: SharingSwitches.DEFAULT,
        reviewed = friends.isReviewed(account.account.id),
        wings = account.wings.map { WingSharing(it.wing, it.isShared) },
        reviewCount = account.wings.filter { it.isShared }.flatMap { it.library.items }.filter { !it.hidden }.sumOf { item ->
            item.reads.count { it.review != null } + (item.seasons.map { it.opinion } + item.opinion).count { it?.review != null }
        },
        friendsLetter = account.account.id in friends.friendsLetters,
    )
}
