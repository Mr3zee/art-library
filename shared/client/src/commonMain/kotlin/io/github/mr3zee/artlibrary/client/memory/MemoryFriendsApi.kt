package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.FriendCondition
import io.github.mr3zee.artlibrary.api.friends.FriendInvite
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.VisitPage
import io.github.mr3zee.artlibrary.api.friends.VisitedCover
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedPose
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.friends.VisitedSourceKey
import io.github.mr3zee.artlibrary.api.friends.WingSharing
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.StatusRef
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
) : VisitApi {
    override suspend fun firstPage(friendId: String, knownVersion: String?): VisitPage = call {
        val library = read(friendId)
        val version = library.version()
        if (version == knownVersion) VisitPage(version) else library.page(friendId, version, MemoryPlace())
    }

    override suspend fun nextPage(friendId: String, page: String): VisitPage = call {
        val library = read(friendId)
        val domain = friends.records.first { it.id == friendId }.address.domain
        if (domain != null && friends.instances.changesNow(domain)) changed()
        val version = library.version()
        val place = MemoryPlace.parse(page, state.session().account.id, friendId, version) ?: changed()
        library.page(friendId, version, place)
    }

    override suspend fun copyCover(friendId: String, itemId: String): RecordCover = call {
        val library = try {
            read(friendId)
        } catch (e: GatewayException) {
            when (e.error?.code) {
                ApiErrorCode.NOT_FRIENDS -> noCover()
                ApiErrorCode.FRIEND_INCOMPATIBLE, ApiErrorCode.FRIEND_LOCK_CHECK, ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE -> offline()
                else -> throw e
            }
        }
        val cover = library.items.find { it.id == itemId }?.edition?.cover ?: noCover()
        val key = "cover-copy-${cover.largeUrl.hashCode().toUInt().toString(16)}"
        state.covers.getOrPut(key) {
            RecordCover(key, cover.largeUrl, cover.width, cover.height, cover.dominantColors, cover.smallUrl, cover.mediumUrl)
        }
    }

    private fun noCover(): Nothing = notFound("This cover doesn't exist.")

    private fun VisitedLibrary.page(friendId: String, version: String, place: MemoryPlace): VisitPage =
        page(version, place) { it.toText(state.session().account.id, friendId, version) }

    private fun changed(): Nothing =
        conflict(ApiErrorCode.FRIEND_LIBRARY_CHANGED, "This library changed during the visit. Open it again.")

    /** Checks the friendship for each page. */
    private fun read(friendId: String): VisitedLibrary {
        val accountId = state.session().account.id
        friends.update()
        val record = friends.records.find { it.accountId == accountId && it.id == friendId }
            ?.takeIf { it.state == FriendshipState.ACTIVE } ?: notFriends()
        val library = if (record.address.domain == null) {
            if (friends.condition(record) == FriendCondition.PAUSED) paused()
            state.visibleLibrary(state.accounts.getValue(record.address.userName), friends)
        } else {
            readRemote(record)
        }
        library.checkLimits()
        record.displayName = library.ownerDisplayName
        return library
    }

    private fun readRemote(record: FriendRecord): VisitedLibrary {
        // This instance asks the other one when only the last answer closed the door.
        val condition = friends.condition(record)
        val isClosedHere = condition == FriendCondition.NEW_LOCK ||
            condition == FriendCondition.PAUSED && !record.isPausedByPeer ||
            !friends.isAllowed(record.accountId, checkNotNull(record.address.domain))
        if (isClosedHere) paused()
        return when (val answer = friends.instances.read(record)) {
            is SimulatedInstances.Answer.Room -> {
                record.isNotAvailable = false
                record.isPausedByPeer = false
                answer.library.copy(ownerDisplayName = answer.displayName)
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
    listOf(items, shelves, cart, customStatuses, ownerDisplayName).joinToString("-") { it.hashCode().toUInt().toString(16) }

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

/** Returns the library of [owner] as each friend sees it. "Hidden data" in `docs/federation.md` has the rules. */
internal fun MemoryState.visibleLibrary(owner: MemoryAccount, friends: MemoryFriends): VisitedLibrary {
    val switches = friends.switches[owner.account.id] ?: SharingSwitches.DEFAULT
    // Until the owner confirmed "What friends see", friends see no room. After it, they see each shared one. A visit shows only the books.
    val shownWings = if (friends.isReviewed(owner.account.id)) owner.wings.filter { it.isShared } else emptyList()
    val books = shownWings.find { it.wing == Wing.BOOKS } ?: return VisitedLibrary(owner.account.displayName, emptyList(), null, emptyList(), emptyList())
    return books.library.visible(owner.account.displayName, switches) { editions[it]?.edition }
}

/** An item without an edition in the catalog is absent everywhere, as a hidden item. */
internal fun Library.visible(
    ownerName: String,
    switches: SharingSwitches,
    edition: (id: String) -> BookEdition?,
): VisitedLibrary {
    val visibleItems = items.filter { !it.hidden }.mapNotNull { item ->
        edition(item.recordId)?.let { item.id to item.toVisited(it, switches) }
    }.toMap()
    val visibleShelves = shelves.map { shelf -> shelf.copy(itemIds = shelf.itemIds.filter(visibleItems::containsKey)) }
    val visibleCart = if (switches.showWishlist) cart.filter(visibleItems::containsKey) else null
    // The order of the visible lists. The order of the stored items can show that the owner moved a hidden book.
    val shown = (visibleShelves.map { it.itemIds } + listOf(visibleCart.orEmpty())).flatMap { ids ->
        val list = ids.map(::item)
        ids.zip(list.poses()) { id, pose -> visibleItems.getValue(id).copy(pose = pose) }
    }
    val usedStatuses = shown.mapNotNull { (it.status as? StatusRef.Custom)?.statusId }.toSet()
    return VisitedLibrary(ownerName, visibleShelves, visibleCart, shown, customStatuses.filter { it.id in usedStatuses })
}

/** The poses of the visible items of one list. A friend gets no ID of a stack. */
private fun List<LibraryItem>.poses(): List<VisitedPose> = mapIndexed { index, item ->
    when {
        item.faceOut -> VisitedPose.FACE_OUT
        item.stackId == null -> VisitedPose.STANDING
        item.stackId == getOrNull(index - 1)?.stackId -> VisitedPose.ON_ITEM_BEFORE
        else -> VisitedPose.LYING
    }
}

private fun LibraryItem.toVisited(edition: BookEdition, switches: SharingSwitches) = VisitedItem(
    id = id,
    edition = edition.toVisited(),
    status = status,
    format = format,
    reads = reads.map { read ->
        VisitedRead(
            date = read.date.takeIf { switches.showDates },
            ratingQuarters = read.ratingQuarters.takeIf { switches.showRatings },
            review = read.review.takeIf { switches.showReviews },
        )
    },
    // Without a visible value, nothing shows that the opinion exists.
    opinion = VisitedOpinion(
        ratingQuarters = opinion?.ratingQuarters.takeIf { switches.showRatings },
        review = opinion?.review.takeIf { switches.showReviews },
    ).takeIf { it != VisitedOpinion() },
    standingCrop = standingCrop,
    lyingCrop = lyingCrop,
)

internal fun BookEdition.toVisited() = VisitedEdition(
    title = title,
    subtitle = subtitle,
    authors = authors,
    publisher = publisher,
    publishDate = publishDate,
    pageCount = pageCount,
    language = language,
    heightMm = heightMm,
    widthMm = widthMm,
    thicknessMm = thicknessMm,
    isbn13 = isbn13,
    cover = cover?.toVisited(),
    sourceKey = if (source == BookSource.MANUAL) null else VisitedSourceKey(source, sourceKey),
)

/** There is no server, so the addresses are the ones of the image. The gateway has a route for each friend. */
private fun RecordCover.toVisited() = VisitedCover(width, height, dominantColors, smallUrl, mediumUrl, largeUrl = coverUrl)
