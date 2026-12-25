package io.github.mr3zee.artlibrary.library.sharing

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.AccountTable
import io.github.mr3zee.artlibrary.library.ErrorKind
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.ExperienceTable
import io.github.mr3zee.artlibrary.library.SeasonProgressTable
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
import org.jetbrains.exposed.v1.core.Column
import org.jetbrains.exposed.v1.core.JoinType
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
 * @param instanceWings the wings that this instance has
 */
class Sharing(private val database: ServiceDatabase, private val instanceWings: Set<Wing>) {
    suspend fun settings(accountId: String): SharingSettings = database.snapshot {
        settingsOf(findAccount(accountId) ?: accountNotFound())
    }

    private fun settingsOf(account: ResultRow) = SharingSettings(
        switches = account.toSwitches(),
        isReviewed = account[AccountTable.sharingReviewed],
        wings = wingsOf(account).all(),
        reviewCount = reviewCount(account),
        hasFriendsLetter = account[AccountTable.friendsLetter],
    )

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
            it[showProgress] = switches.showProgress
            it[sharingReviewed] = true
        }
        wingsOf(account).raiseSharingCounters()
        settingsOf(checkNotNull(findAccount(accountId)))
    }

    /** Opens one wing for all friends, or closes it. The switches stay. */
    suspend fun setWingShared(accountId: String, wing: Wing, isShared: Boolean): SharingSettings = database.write {
        val account = lockAccount(parseId(accountId))
        wingsOf(account).setShared(wing, isShared)
        settingsOf(account)
    }

    /** @param kindsOfReader the kinds that the app of the friend knows */
    suspend fun sharedOutline(accountId: String, wing: Wing?, kindsOfReader: Set<ItemKind>): SharedSnapshot<SharedOutline> = database.snapshot {
        val account = visitedAccount(accountId) ?: accountNotFound()
        val ownerDisplayName = account[AccountTable.displayName]
        val sharedWings = shownWings(account).map { it.wing }
        when (val shown = shownWing(account, wing)) {
            null -> SharedSnapshot(closedWing(ownerDisplayName, sharedWings), COUNTER_OF_CLOSED_WING)
            else -> SharedSnapshot(visibleItems(account, shown, kindsOfReader).outline(ownerDisplayName, sharedWings), shown.sharingCounter)
        }
    }

    /** Returns the items after [afterItem], or no items when the wing doesn't show it. See [VisibleItems.items]. */
    suspend fun sharedItems(
        accountId: String, wing: Wing?, kindsOfReader: Set<ItemKind>, afterItem: String?, readsOfItem: Int?,
    ): SharedSnapshot<SharedItems?> = database.snapshot {
        val account = visitedAccount(accountId) ?: accountNotFound()
        val after = afterItem?.let(::parseId)
        val isUnknown = afterItem != null && after == null
        when (val shown = shownWing(account, wing)) {
            null -> SharedSnapshot(NO_ITEMS.takeIf { afterItem == null }, COUNTER_OF_CLOSED_WING)
            else -> SharedSnapshot(if (isUnknown) null else visibleItems(account, shown, kindsOfReader).items(after, readsOfItem), shown.sharingCounter)
        }
    }

    /** Returns the record of an item that friends see in one of the wings. */
    suspend fun sharedRecord(accountId: String, itemId: String): SharedRecord = database.snapshot {
        val item = parseId(itemId)
        val account = visitedAccount(accountId)
        val record = if (item == null || account == null) null else {
            shownWings(account).firstNotNullOfOrNull { visibleItems(account, it, ALL_KINDS).record(item) }
        }
        record ?: notFound("This library doesn't show this book.")
    }

    suspend fun counter(accountId: String, wing: Wing?): Long = database.snapshot {
        val account = visitedAccount(accountId) ?: accountNotFound()
        shownWing(account, wing)?.sharingCounter ?: COUNTER_OF_CLOSED_WING
    }

    private fun wingsOf(account: ResultRow) = AccountWings(account[AccountTable.id], instanceWings)

    private fun shownWings(account: ResultRow): List<WingState> =
        wingsForFriends(wingsOf(account), isReviewed = account[AccountTable.sharingReviewed])

    /** Returns `null` for each wing that friends don't see, for whatever reason. All functions for friends then give one answer (P-046). */
    private fun shownWing(account: ResultRow, wing: Wing?): WingState? = shownWings(account).find { it.wing == wing }

    private fun visibleItems(account: ResultRow, shown: WingState, kindsOfReader: Set<ItemKind>) =
        VisibleItems(account[AccountTable.id], shown.wing, account.toSwitches(), kindsOfReader)

    /** The owner of a library for a friend. All calls that a friend causes use it, so no friend sees an account that is off. */
    private fun visitedAccount(accountId: String): ResultRow? =
        findAccount(accountId)?.also { if (it[AccountTable.isOff]) fail(ErrorKind.WRONG_STATE, "This library isn't open at the moment.") }

    /**
     * For the owner: the number of reviews that friends can read when all switches are on and the owner confirmed "What friends see". The card shows the
     * number before the confirmation, so the number must not wait for it.
     */
    private fun reviewCount(account: ResultRow): Int =
        wingsForFriends(wingsOf(account), isReviewed = true).sumOf { reviewCount(account[AccountTable.id], it.wing) }.toInt()

    private fun reviewCount(accountId: Uuid, wing: Wing): Long {
        val isShown = itemsForFriends(accountId, wing, ALL_KINDS)
        fun reviewsIn(review: Column<String?>, itemId: Column<Uuid>) =
            review.table.join(ItemTable, JoinType.INNER, itemId, ItemTable.id).select(itemId).where { isShown and review.isNotNull() }.count()
        return ItemTable.select(ItemTable.id).where { isShown and ItemTable.opinionReview.isNotNull() }.count() +
            reviewsIn(ExperienceTable.review, ExperienceTable.itemId) +
            reviewsIn(SeasonProgressTable.opinionReview, SeasonProgressTable.itemId)
    }

    private companion object {
        /** Always the same, so that nothing in the instance can tell a friend that a closed wing changed. */
        const val COUNTER_OF_CLOSED_WING = 0L

        /** A cover has no list of kinds in its request, and the owner knows all kinds. */
        val ALL_KINDS = ItemKind.entries.toSet()
        val NO_ITEMS = SharedItems(continuedReads = emptyList(), items = emptyList(), hasMoreReads = false)
    }
}

/** The one answer for each wing that friends don't see. It has nothing about the wing. */
private fun closedWing(ownerDisplayName: String, sharedWings: List<Wing>) = SharedOutline(
    ownerDisplayName = ownerDisplayName,
    sharedWings = sharedWings,
    shelves = emptyList(),
    cartItemCount = null,
    customStatuses = emptyList(),
    recordIds = ByteArray(0),
    customStatusNumbers = ByteArray(0),
    itemHashes = ByteArray(0),
    poses = emptyList(),
)

private fun ResultRow.toSwitches() = SharingSwitches(
    showRatings = this[AccountTable.showRatings],
    showDates = this[AccountTable.showDates],
    showReviews = this[AccountTable.showReviews],
    showWishlist = this[AccountTable.showWishlist],
    showProgress = this[AccountTable.showProgress],
)

internal fun tooLarge(): Nothing = fail(ErrorKind.LIMIT_REACHED, "This library is too large for a visit.")
