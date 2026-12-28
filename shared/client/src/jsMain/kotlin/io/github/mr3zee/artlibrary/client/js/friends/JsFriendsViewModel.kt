@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.friends

import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.FriendBlock
import io.github.mr3zee.artlibrary.api.friends.NewLock
import io.github.mr3zee.artlibrary.client.friends.AddressCard
import io.github.mr3zee.artlibrary.client.friends.FriendsState
import io.github.mr3zee.artlibrary.client.friends.FriendsViewModel
import io.github.mr3zee.artlibrary.client.friends.RequestDraft
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.ProblemView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.library.Loading
import kotlin.time.Instant

@JsExport
@JsName("createFriendsViewModel")
fun createJsFriendsViewModel(gateway: JsGateway): JsFriendsViewModel =
    JsFriendsViewModel(FriendsViewModel(gateway.session.friends, ownOrigin = pageOrigin()))

/** `null` outside of a page. */
private fun pageOrigin(): String? = js("globalThis.location ? globalThis.location.origin : null") as String?

/** The address book. See `FriendsViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("FriendsViewModel")
class JsFriendsViewModel internal constructor(private val model: FriendsViewModel) :
    JsViewModel<FriendsView>(model.toViewSource(::FriendsView)) {
    fun refresh() {
        model.refresh()
    }

    fun typeRecipient(text: String) {
        model.typeRecipient(text)
    }

    fun checkRecipient() {
        model.checkRecipient()
    }

    fun changeRecipient() {
        model.changeRecipient()
    }

    fun clearDraft() {
        model.clearDraft()
    }

    fun sendRequest() {
        model.sendRequest()
    }

    fun cancelRequest(requestId: String) {
        model.cancelRequest(requestId)
    }

    fun accept(letterId: String, confirmedKeyId: String? = null) {
        model.accept(letterId, confirmedKeyId)
    }

    fun decline(letterId: String) {
        model.decline(letterId)
    }

    fun removeFriend(friendId: String) {
        model.removeFriend(friendId)
    }

    fun confirmNewLock(id: String, confirmedKeyId: String) {
        model.confirmNewLock(id, confirmedKeyId)
    }

    fun blockAddress(address: String) {
        model.blockAddress(address)
    }

    fun blockDomain(domain: String) {
        model.blockDomain(domain)
    }

    fun unblock(blockId: String) {
        model.unblock(blockId)
    }

    fun dismissProblem() {
        model.dismissProblem()
    }
}

/**
 * See `FriendsState` in `shared/client`.
 *
 * @property isLoaded the book has its cards. They can be out of date when [failure] isn't `null`.
 * @property received the requests that wait for an answer. `LettersViewModel` has all letters.
 */
@JsExport
class FriendsView internal constructor(state: FriendsState) {
    val isLoaded: Boolean = state.ownAddress != null
    val isLoading: Boolean = state.loading == Loading.Running
    val failure: MessageView? = (state.loading as? Loading.Failed)?.message?.let(::MessageView)
    val ownAddress: String? = state.ownAddress
    val otherInstancesAllowed: Boolean = state.otherInstancesAllowed
    val cards: Array<AddressCardView> = state.cards.map(::AddressCardView).toTypedArray()
    val received: Array<LetterView> = state.received.map(::LetterView).toTypedArray()
    val blocks: Array<BlockView> = state.blocks.map(::BlockView).toTypedArray()
    val draft: RequestDraftView = RequestDraftView(state.draft)
    val problem: ProblemView? = state.problem?.let(::ProblemView)
}

/**
 * One card of the address book. Always show the complete [address] with the [displayName].
 *
 * @property displayName `null` for a sent request
 * @property condition `OPEN`, `WAITING`, `NEW_LOCK`, `PAUSED`, or `NOT_AVAILABLE` for a friend, and `SENT` for a sent request
 * @property sentAtMillis the time in milliseconds, or `null` for a friend
 * @property expiresAtMillis the time when a sent request goes away, in milliseconds, or `null` for a friend
 */
@JsExport
class AddressCardView internal constructor(card: AddressCard) {
    val id: String = card.id
    val address: String = card.address
    val displayName: String? = (card as? AddressCard.OfFriend)?.displayName
    val condition: String = (card as? AddressCard.OfFriend)?.condition?.name ?: "SENT"
    val newLock: NewLockView? = card.newLock?.let(::NewLockView)
    val sentAtMillis: Double? = (card as? AddressCard.Sent)?.sentAt?.toMillis()
    val expiresAtMillis: Double? = (card as? AddressCard.Sent)?.expiresAt?.toMillis()
}

/** The IDs of the two instance keys. @property offeredKeyId the value for the confirmation */
@JsExport
class NewLockView internal constructor(lock: NewLock) {
    val knownKeyId: String = lock.knownKeyId
    val offeredKeyId: String = lock.offeredKeyId
}

/** One of [address] and [domain] isn't `null`. */
@JsExport
class BlockView internal constructor(block: FriendBlock) {
    val id: String = block.id
    val address: String? = (block.target as? BlockTarget.Address)?.address
    val domain: String? = (block.target as? BlockTarget.Domain)?.domain
}

/**
 * See `RequestDraft` in `shared/client`.
 *
 * @property text can have a secret. Don't give it to a test hook or a log.
 * @property phase `WRITING`, `CHECKING`, `SENDING`, or `SENT`
 * @property recipient the complete address after the check, or `null`
 * @property foreignOrigin the start of an invite link of another library, or `null`. Show it with the [recipient].
 */
@JsExport
class RequestDraftView internal constructor(draft: RequestDraft) {
    val text: String = draft.text
    val phase: String = draft.phase.name
    val recipient: String? = draft.recipient?.address
    val isInvite: Boolean = draft.recipient?.isInvite == true
    val foreignOrigin: String? = draft.recipient?.foreignOrigin
    val problem: MessageView? = draft.problem?.let(::MessageView)
}

internal fun Instant.toMillis(): Double = toEpochMilliseconds().toDouble()
