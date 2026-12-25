package io.github.mr3zee.artlibrary.library.collection

import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.firstShelfName
import io.github.mr3zee.artlibrary.library.ErrorKind
import io.github.mr3zee.artlibrary.library.ShelfTable
import io.github.mr3zee.artlibrary.library.WingStateTable
import io.github.mr3zee.artlibrary.library.fail
import io.github.mr3zee.artlibrary.library.notFound
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.plus
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update

/**
 * A wing that an account opened.
 *
 * @property isShared `false`: the owner closed the wing for friends
 */
data class WingState(val wing: Wing, val revision: Long, val sharingCounter: Long, val isShared: Boolean)

/**
 * @property opened in the order of the rooms
 * @property openable the other wings of the instance
 */
data class WingsOfAccount(val opened: List<WingState>, val openable: List<Wing>)

/**
 * The wings of one account, inside a transaction. A new account has none, because its user chooses the first room (P-163). A change needs the lock
 * of the account.
 *
 * @param ofInstance the wings that this instance has. The account can't use another one, also when it opened it before.
 */
internal class AccountWings(private val accountId: Uuid, private val ofInstance: Set<Wing>) {
    /** In the order of the rooms. */
    fun all(): List<WingState> = stored().filter { it.wing in ofInstance }

    fun opened(wing: Wing): WingState = all().find { it.wing == wing } ?: wingNotOpen()

    fun withOpenable(): WingsOfAccount {
        val opened = all()
        return WingsOfAccount(opened, Wing.entries.filter { it in ofInstance } - opened.map { it.wing }.toSet())
    }

    /** Does nothing when the wing is open. Friends see each new wing at once (P-163). */
    fun open(wing: Wing) {
        if (wing !in ofInstance) wingNotOpen()
        val stored = stored()
        if (stored.any { it.wing == wing }) return
        insert(wing, position = stored.size)
        raiseSharingCounters()
    }

    /** Shows the wing to friends, or closes it for them. */
    fun setShared(wing: Wing, isShared: Boolean) {
        opened(wing)
        WingStateTable.update({ isOwn(wing) }) { it[WingStateTable.isShared] = isShared }
        raiseSharingCounters()
    }

    /** The cart and the crate need no row: they are the items of the wing that have no shelf. */
    private fun insert(wing: Wing, position: Int) {
        WingStateTable.insert {
            it[accountId] = this@AccountWings.accountId
            it[WingStateTable.wing] = wing
            it[WingStateTable.position] = position
        }
        ShelfTable.insert {
            it[id] = Uuid.random()
            it[accountId] = this@AccountWings.accountId
            it[ShelfTable.wing] = wing
            it[name] = firstShelfName(wing)
            it[ShelfTable.position] = 0
        }
    }

    fun reorder(wings: List<Wing>) {
        // The size also finds a wing that is in the request twice.
        val open = all().map { it.wing }
        if (wings.size != open.size || wings.toSet() != open.toSet()) fail(ErrorKind.WRONG_STATE, "Your rooms changed. Try again.")
        val order = wings + stored().map { it.wing }.filter { it !in ofInstance }
        for ((index, wing) in order.withIndex()) {
            WingStateTable.update({ isOwn(wing) }) { it[position] = index }
        }
        raiseSharingCounters()
    }

    /** For a change that friends can see in each wing. The list of the shared wings is in the answer for each wing. */
    fun raiseSharingCounters() {
        WingStateTable.update({ WingStateTable.accountId eq accountId }) { it[sharingCounter] = sharingCounter + 1L }
    }

    fun setCounters(wing: Wing, revision: Long, sharingCounter: Long) {
        WingStateTable.update({ isOwn(wing) }) {
            it[WingStateTable.revision] = revision
            it[WingStateTable.sharingCounter] = sharingCounter
        }
    }

    private fun isOwn(wing: Wing) = (WingStateTable.accountId eq accountId) and (WingStateTable.wing eq wing)

    private fun stored(): List<WingState> = WingStateTable.selectAll()
        .where { WingStateTable.accountId eq accountId }
        .orderBy(WingStateTable.position)
        .map { WingState(it[WingStateTable.wing], it[WingStateTable.revision], it[WingStateTable.sharingCounter], it[WingStateTable.isShared]) }
}

/** One answer for a wing that the account didn't open and for one that the instance doesn't have. The gateway has the same text for an unknown wing. */
internal fun wingNotOpen(): Nothing = notFound("This doesn't exist.")
