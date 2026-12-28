@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.friends

import io.github.mr3zee.artlibrary.client.friends.LettersState
import io.github.mr3zee.artlibrary.client.friends.LettersViewModel
import io.github.mr3zee.artlibrary.client.friends.MailLetter
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.ProblemView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.library.Loading

@JsExport
@JsName("createLettersViewModel")
fun createJsLettersViewModel(gateway: JsGateway): JsLettersViewModel = JsLettersViewModel(LettersViewModel(gateway.session))

/** The mail. See `LettersViewModel` in `shared/client` for the rules of the actions and for the times of the requests. */
@JsExport
@JsName("LettersViewModel")
class JsLettersViewModel internal constructor(private val model: LettersViewModel) :
    JsViewModel<LettersView>(model.toViewSource(::LettersView)) {
    /** Call it at the start and at each `visibilitychange`. */
    fun setPageVisible(isVisible: Boolean) {
        model.setPageVisible(isVisible)
    }

    /** Call it at each focus of the window and at each opening of the address book. */
    fun refresh() {
        model.refresh()
    }

    fun read(letterId: String) {
        model.read(letterId)
    }

    fun accept(letterId: String, confirmedKeyId: String? = null) {
        model.accept(letterId, confirmedKeyId)
    }

    fun decline(letterId: String) {
        model.decline(letterId)
    }

    fun confirmLock(letterId: String, confirmedKeyId: String) {
        model.confirmLock(letterId, confirmedKeyId)
    }

    fun endContact(letterId: String) {
        model.endContact(letterId)
    }

    fun blockSender(letterId: String, wholeDomain: Boolean = false) {
        model.blockSender(letterId, wholeDomain)
    }

    fun putAway(letterId: String) {
        model.putAway(letterId)
    }

    fun dismissProblem() {
        model.dismissProblem()
    }
}

/** See `LettersState` in `shared/client`. @property letters the oldest first @property isComplete a letter that comes from now on is new */
@JsExport
class LettersView internal constructor(state: LettersState) {
    val isLoading: Boolean = state.loading == Loading.Running
    val failure: MessageView? = (state.loading as? Loading.Failed)?.message?.let(::MessageView)
    val letters: Array<LetterView> =
        state.letters.map { LetterView(it, it.id in state.readIds, it.id in state.busyIds) }.toTypedArray()
    val isComplete: Boolean = state.isComplete
    val problem: ProblemView? = state.problem?.let(::ProblemView)
}

/**
 * One letter. See `MailLetter` in `shared/client` for the kinds.
 *
 * @property kind `REQUEST`, `INVITE_USED`, `NEW_LOCK`, `INVITE_NOT_VALID`, `FRIENDS_EXIST`, `PASSWORD_LINK_USED`, `INSTANCE_KEY`, or `OTHER`
 * @property address the complete address of the other person, or `null` for a letter without one
 * @property displayName the name that the other person selected, or `null`
 * @property receivedAtMillis the time in milliseconds, or `null` when the server gives none
 * @property newLock the keys to compare, for `NEW_LOCK` and for a `REQUEST` with a new key
 * @property isFriendAlready a `REQUEST` from the address of a friend. An acceptance ends the old friendship.
 * @property hasUnconfirmedInvite a `REQUEST` that can be from another person than the one who gave the invite link
 * @property isFriend `NEW_LOCK` is about a friend, and not about a sent request. `INVITE_USED`: the friend is still there.
 * @property isBackupMissing for `INSTANCE_KEY`
 * @property isKeyRejected for `INSTANCE_KEY`
 */
@JsExport
class LetterView internal constructor(letter: MailLetter, val isRead: Boolean = false, val isBusy: Boolean = false) {
    val id: String = letter.id
    val kind: String = when (letter) {
        is MailLetter.Request -> "REQUEST"
        is MailLetter.InviteUsed -> "INVITE_USED"
        is MailLetter.NewLock -> "NEW_LOCK"
        is MailLetter.InviteNotValid -> "INVITE_NOT_VALID"
        MailLetter.FriendsExist -> "FRIENDS_EXIST"
        is MailLetter.PasswordLinkUsed -> "PASSWORD_LINK_USED"
        is MailLetter.InstanceKey -> "INSTANCE_KEY"
        is MailLetter.Other -> "OTHER"
    }
    val address: String? = when (letter) {
        is MailLetter.Request -> letter.address
        is MailLetter.InviteUsed -> letter.address
        is MailLetter.NewLock -> letter.address
        is MailLetter.InviteNotValid -> letter.address
        is MailLetter.Other -> letter.address
        MailLetter.FriendsExist, is MailLetter.PasswordLinkUsed, is MailLetter.InstanceKey -> null
    }
    val displayName: String? = when (letter) {
        is MailLetter.Request -> letter.displayName
        is MailLetter.InviteUsed -> letter.displayName
        is MailLetter.NewLock -> letter.displayName
        is MailLetter.Other -> letter.displayName
        else -> null
    }
    val receivedAtMillis: Double? = letter.receivedAt?.toMillis()
    val newLock: NewLockView? = ((letter as? MailLetter.Request)?.newLock ?: (letter as? MailLetter.NewLock)?.lock)?.let(::NewLockView)
    val isFriendAlready: Boolean = (letter as? MailLetter.Request)?.isFriendAlready == true
    val hasUnconfirmedInvite: Boolean = (letter as? MailLetter.Request)?.hasUnconfirmedInvite == true
    val isFriend: Boolean = (letter as? MailLetter.NewLock)?.isFriend == true || (letter as? MailLetter.InviteUsed)?.friendId != null
    val isBackupMissing: Boolean = (letter as? MailLetter.InstanceKey)?.isBackupMissing == true
    val isKeyRejected: Boolean = (letter as? MailLetter.InstanceKey)?.isRejected == true
    val canPutAway: Boolean = letter.canPutAway
}
