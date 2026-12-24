package io.github.mr3zee.artlibrary.library.collection

import io.github.mr3zee.artlibrary.domain.OPEN_WINGS
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.firstShelfName
import io.github.mr3zee.artlibrary.library.ErrorKind
import io.github.mr3zee.artlibrary.library.ShelfTable
import io.github.mr3zee.artlibrary.library.WingStateTable
import io.github.mr3zee.artlibrary.library.fail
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
 * @property isShared the owner's answer to "Can your friends see this room?" (P-146). `null`: nobody asked yet. Only `true` shows the wing.
 */
data class WingState(val wing: Wing, val revision: Long, val sharingCounter: Long, val isShared: Boolean?)

/** The wing that a new account opens. Step M12 of `docs/media-model.md` asks the user (P-143, Q-056). */
internal fun firstWingOfNewAccount(): Wing = Wing.BOOKS

/**
 * The wings of one account, inside a transaction. A change needs the lock of the account.
 *
 * @param released the wings that this release has. The account can't use another one, also when it opened it before.
 */
internal class AccountWings(private val accountId: Uuid, private val released: Set<Wing> = OPEN_WINGS) {
    /** In the order of the rooms. Empty only when the account doesn't exist. */
    fun all(): List<WingState> = stored().filter { it.wing in released }

    fun opened(wing: Wing): WingState = all().find { it.wing == wing } ?: wingNotOpen()

    /** For a new account. Its friends see the books without a question. Each other first wing waits for the answer of the owner. */
    fun openFirst() {
        val wing = firstWingOfNewAccount()
        insert(wing, position = 0, isShared = if (wing == Wing.BOOKS) true else null)
    }

    /** Does nothing when the wing is open. */
    fun open(wing: Wing) {
        if (wing !in released) fail(ErrorKind.WRONG_STATE, "This library doesn't have this room yet.")
        val stored = stored()
        if (stored.none { it.wing == wing }) insert(wing, position = stored.size, isShared = null)
    }

    /** The cart and the crate need no row: they are the items of the wing that have no shelf. */
    private fun insert(wing: Wing, position: Int, isShared: Boolean?) {
        WingStateTable.insert {
            it[accountId] = this@AccountWings.accountId
            it[WingStateTable.wing] = wing
            it[WingStateTable.position] = position
            it[WingStateTable.isShared] = isShared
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
        val order = wings + stored().map { it.wing }.filter { it !in released }
        for ((index, wing) in order.withIndex()) {
            WingStateTable.update({ isOwn(wing) }) { it[position] = index }
        }
        raiseSharingCounters()
    }

    /** For a change that friends can see in each wing. */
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

internal fun wingNotOpen(): Nothing = fail(ErrorKind.WRONG_STATE, "You haven't opened this room yet.")
