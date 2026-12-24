package io.github.mr3zee.artlibrary.library.sharing

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.domain.OPEN_WINGS
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.AccountTable
import io.github.mr3zee.artlibrary.library.ErrorKind
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.ExperienceTable
import io.github.mr3zee.artlibrary.library.accountNotFound
import io.github.mr3zee.artlibrary.library.collection.AccountWings
import io.github.mr3zee.artlibrary.library.collection.WingState
import io.github.mr3zee.artlibrary.library.fail
import io.github.mr3zee.artlibrary.library.findAccount
import io.github.mr3zee.artlibrary.library.lockAccount
import io.github.mr3zee.artlibrary.library.notFound
import io.github.mr3zee.artlibrary.library.parseId
import io.github.mr3zee.artlibrary.library.snapshot
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.isNotNull
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.update

/**
 * The switches of an account, and the library that its friends see. `sharing.proto` has the rules of each function.
 *
 * In the functions for friends, a wing is `null` when the request has an unknown value. It is one more wing that friends don't see.
 *
 * @param releasedWings the wings that this release has
 */
class Sharing(private val database: ServiceDatabase, private val releasedWings: Set<Wing> = OPEN_WINGS) {
    suspend fun settings(accountId: String): SharingSettings = database.snapshot {
        val account = findAccount(accountId) ?: accountNotFound()
        SharingSettings(
            switches = account.toSwitches(),
            isReviewed = account[AccountTable.sharingReviewed],
            reviewCount = reviewCount(account[AccountTable.id]),
            hasFriendsLetter = account[AccountTable.friendsLetter],
        )
    }

    suspend fun removeFriendsLetter(accountId: String): SharingSettings {
        database.write {
            val id = parseId(accountId) ?: accountNotFound()
            val changed = AccountTable.update({ AccountTable.id eq id }) { it[friendsLetter] = false }
            if (changed == 0) accountNotFound()
        }
        return settings(accountId)
    }

    suspend fun updateSettings(accountId: String, switches: SharingSwitches): SharingSettings = database.write {
        val account = lockAccount(parseId(accountId))
        val id = account[AccountTable.id]
        AccountTable.update({ AccountTable.id eq id }) {
            it[showRatings] = switches.showRatings
            it[showDates] = switches.showDates
            it[showReviews] = switches.showReviews
            it[showWishlist] = switches.showWishlist
            it[sharingReviewed] = true
        }
        AccountWings(id, releasedWings).raiseSharingCounters()
        SharingSettings(switches, isReviewed = true, reviewCount(id), account[AccountTable.friendsLetter])
    }

    suspend fun sharedOutline(accountId: String, wing: Wing?): SharedSnapshot<SharedOutline> = database.snapshot {
        val account = visitedAccount(accountId) ?: accountNotFound()
        val ownerDisplayName = account[AccountTable.displayName]
        when (val shown = shownWing(account, wing)) {
            null -> SharedSnapshot(closedWing(ownerDisplayName), COUNTER_OF_CLOSED_WING)
            else -> SharedSnapshot(visibleItems(account, shown).outline(ownerDisplayName), shown.sharingCounter)
        }
    }

    /** Returns the items after [afterItem], or no items when the wing doesn't show it. See [VisibleItems.items]. */
    suspend fun sharedItems(accountId: String, wing: Wing?, afterItem: String?, readsOfItem: Int?): SharedSnapshot<SharedItems?> = database.snapshot {
        val account = visitedAccount(accountId) ?: accountNotFound()
        val after = afterItem?.let(::parseId)
        val isUnknown = afterItem != null && after == null
        when (val shown = shownWing(account, wing)) {
            null -> SharedSnapshot(NO_ITEMS.takeIf { afterItem == null }, COUNTER_OF_CLOSED_WING)
            else -> SharedSnapshot(if (isUnknown) null else visibleItems(account, shown).items(after, readsOfItem), shown.sharingCounter)
        }
    }

    /** Returns the record of an item that friends see in one of the wings. */
    suspend fun sharedRecord(accountId: String, itemId: String): Uuid = database.snapshot {
        val item = parseId(itemId)
        val account = visitedAccount(accountId)
        val record = if (item == null || account == null) null else {
            shownWings(account).firstNotNullOfOrNull { visibleItems(account, it).record(item) }
        }
        record ?: notFound("This library doesn't show this book.")
    }

    suspend fun counter(accountId: String, wing: Wing?): Long = database.snapshot {
        val account = visitedAccount(accountId) ?: accountNotFound()
        shownWing(account, wing)?.sharingCounter ?: COUNTER_OF_CLOSED_WING
    }

    private fun shownWings(account: ResultRow): List<WingState> = wingsForFriends(AccountWings(account[AccountTable.id], releasedWings))

    /** Returns `null` for each wing that friends don't see, for whatever reason. All functions for friends then give one answer (P-046). */
    private fun shownWing(account: ResultRow, wing: Wing?): WingState? = shownWings(account).find { it.wing == wing }

    private fun visibleItems(account: ResultRow, shown: WingState) = VisibleItems(account[AccountTable.id], shown.wing, account.toSwitches())

    /** The owner of a library for a friend. All calls that a friend causes use it, so no friend sees an account that is off. */
    private fun visitedAccount(accountId: String): ResultRow? =
        findAccount(accountId)?.also { if (it[AccountTable.isOff]) fail(ErrorKind.WRONG_STATE, "This library isn't open at the moment.") }

    private fun reviewCount(accountId: Uuid): Int =
        wingsForFriends(AccountWings(accountId, releasedWings)).sumOf { reviewCount(accountId, it.wing) }

    private fun reviewCount(accountId: Uuid, wing: Wing): Int {
        val isShown = itemsForFriends(accountId, wing)
        val inReads = experiencesWithItems().select(ExperienceTable.id).where { isShown and experiencesForFriends and ExperienceTable.review.isNotNull() }.count()
        val inOpinions = ItemTable.select(ItemTable.id).where { isShown and ItemTable.opinionReview.isNotNull() }.count()
        return (inReads + inOpinions).toInt()
    }

    private companion object {
        /** Always the same, so that nothing in the instance can tell a friend that a closed wing changed. */
        const val COUNTER_OF_CLOSED_WING = 0L
        val NO_ITEMS = SharedItems(continuedReads = emptyList(), items = emptyList(), hasMoreReads = false)
    }
}

private fun closedWing(ownerDisplayName: String) = SharedOutline(
    ownerDisplayName = ownerDisplayName,
    shelves = emptyList(),
    cartItemCount = null,
    customStatuses = emptyList(),
    recordIds = ByteArray(0),
    customStatusNumbers = ByteArray(0),
    itemHashes = ByteArray(0),
)

private fun ResultRow.toSwitches() = SharingSwitches(
    showRatings = this[AccountTable.showRatings],
    showDates = this[AccountTable.showDates],
    showReviews = this[AccountTable.showReviews],
    showWishlist = this[AccountTable.showWishlist],
)

internal fun tooLarge(): Nothing = fail(ErrorKind.LIMIT_REACHED, "This library is too large for a visit.")
