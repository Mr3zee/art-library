package io.github.mr3zee.artlibrary.library.sharing

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.library.AccountTable
import io.github.mr3zee.artlibrary.library.ErrorKind
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.ReadTable
import io.github.mr3zee.artlibrary.library.accountNotFound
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

/** The switches of an account, and the library that its friends see. `sharing.proto` has the rules of each function. */
class Sharing(private val database: ServiceDatabase) {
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
            it[sharingCounter] = account[sharingCounter] + 1
        }
        SharingSettings(switches, isReviewed = true, reviewCount(id), account[AccountTable.friendsLetter])
    }

    suspend fun sharedOutline(accountId: String): SharedSnapshot<SharedOutline> = database.snapshot {
        val account = visitedAccount(accountId) ?: accountNotFound()
        val outline = VisibleItems(account[AccountTable.id], account.toSwitches())
            .outline(ownerDisplayName = account[AccountTable.displayName])
        SharedSnapshot(outline, account[AccountTable.sharingCounter])
    }

    /** Returns the items after [afterItem], or no items when the account doesn't show it. See [VisibleItems.items]. */
    suspend fun sharedItems(accountId: String, afterItem: String?, readsOfItem: Int?): SharedSnapshot<SharedItems?> = database.snapshot {
        val account = visitedAccount(accountId) ?: accountNotFound()
        val after = afterItem?.let(::parseId)
        val items = if (afterItem != null && after == null) null else {
            VisibleItems(account[AccountTable.id], account.toSwitches()).items(after, readsOfItem)
        }
        SharedSnapshot(items, account[AccountTable.sharingCounter])
    }

    /** Returns the edition of a visible item. */
    suspend fun sharedEdition(accountId: String, itemId: String): Uuid = database.snapshot {
        val item = parseId(itemId)
        val account = visitedAccount(accountId)
        val edition = if (item == null || account == null) null else {
            VisibleItems(account[AccountTable.id], account.toSwitches()).edition(item)
        }
        edition ?: notFound("This library doesn't show this book.")
    }

    suspend fun counter(accountId: String): Long = database.query {
        (visitedAccount(accountId) ?: accountNotFound())[AccountTable.sharingCounter]
    }

    /** The owner of a library for a friend. All calls that a friend causes use it, so no friend sees an account that is off. */
    private fun visitedAccount(accountId: String): ResultRow? =
        findAccount(accountId)?.also { if (it[AccountTable.isOff]) fail(ErrorKind.WRONG_STATE, "This library isn't open at the moment.") }

    private fun reviewCount(accountId: Uuid): Int {
        val isShown = (ItemTable.accountId eq accountId) and (ItemTable.hidden eq false)
        val inReads = readsWithItems().select(ReadTable.id).where { isShown and ReadTable.review.isNotNull() }.count()
        val inOpinions = ItemTable.select(ItemTable.id).where { isShown and ItemTable.opinionReview.isNotNull() }.count()
        return (inReads + inOpinions).toInt()
    }
}

private fun ResultRow.toSwitches() = SharingSwitches(
    showRatings = this[AccountTable.showRatings],
    showDates = this[AccountTable.showDates],
    showReviews = this[AccountTable.showReviews],
    showWishlist = this[AccountTable.showWishlist],
)

internal fun tooLarge(): Nothing = fail(ErrorKind.LIMIT_REACHED, "This library is too large for a visit.")
