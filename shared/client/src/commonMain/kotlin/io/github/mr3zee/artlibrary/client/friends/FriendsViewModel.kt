package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.Friend
import io.github.mr3zee.artlibrary.api.friends.FriendBlock
import io.github.mr3zee.artlibrary.api.friends.FriendCondition
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.NewLock
import io.github.mr3zee.artlibrary.api.friends.SentRequest
import io.github.mr3zee.artlibrary.api.friends.SentRequestState
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.client.toMessage
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.domain.InviteLink
import io.github.mr3zee.artlibrary.domain.Validation
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant

/**
 * The address book.
 *
 * @property ownAddress the address that the user gives to a friend, or `null` before the first load
 * @property otherInstancesAllowed false: only friends on the own instance work
 * @property cards the friends by name and the sent requests by address, in one order
 * @property received the requests that wait for an answer of the user, the oldest first
 * @property draft the card for a new friend
 * @property problem the reason why the last action failed, until the next action
 */
data class FriendsState(
    val loading: Loading = Loading.NotStarted,
    val ownAddress: String? = null,
    val otherInstancesAllowed: Boolean = true,
    val cards: List<AddressCard> = emptyList(),
    val received: List<MailLetter.Request> = emptyList(),
    val blocks: List<FriendBlock> = emptyList(),
    val draft: RequestDraft = RequestDraft(),
    val problem: Problem? = null,
)

/** A card in the address book. Always show the complete [address] (T-101). */
sealed interface AddressCard {
    val id: String
    val address: String
    val newLock: NewLock?

    /** @property displayName the other user selects it, so it proves nothing */
    data class OfFriend(
        override val id: String,
        override val address: String,
        val displayName: String,
        val condition: CardCondition,
        override val newLock: NewLock?,
    ) : AddressCard

    /**
     * A request without an answer. It is the same for a request that nobody read, a decline, a block, and an address that doesn't exist (P-046). A
     * request with an invite that isn't valid is a [MailLetter.InviteNotValid] and no card.
     */
    data class Sent(
        override val id: String,
        override val address: String,
        val sentAt: Instant,
        val expiresAt: Instant,
        override val newLock: NewLock?,
    ) : AddressCard
}

/** [FriendCondition] without the unknown value, which is the same as [PAUSED]. */
enum class CardCondition { OPEN, WAITING, NEW_LOCK, PAUSED, NOT_AVAILABLE }

enum class DraftPhase {
    /** The user writes an address or an invite link. */
    WRITING,

    /** The client understood the text. Show [RequestDraft.recipient] and the sharing switches before the user sends it. */
    CHECKING,
    SENDING,

    /** The same for each request, whatever happens to it (P-046). */
    SENT,
}

/**
 * @property text can have the secret code of an invite link. Don't log it, and don't give it to a test hook.
 * @property problem the reason why the text isn't an address or a link, or `null`
 */
data class RequestDraft(
    val text: String = "",
    val phase: DraftPhase = DraftPhase.WRITING,
    val recipient: Recipient? = null,
    val problem: Message? = null,
) {
    override fun toString(): String = "RequestDraft(phase=$phase)"
}

/**
 * @property address the complete address
 * @property foreignOrigin the start of an invite link that isn't the address of this app, or `null`. Show both: the link can be from another library
 *   where another person has this name.
 */
data class Recipient(val address: String, val isInvite: Boolean = false, val foreignOrigin: String? = null)

/**
 * The friends, the sent requests, and the blocks of the reader.
 *
 * A sender learns nothing about a request without success (P-046). So each request takes at least [sendingTime] and ends in [DraftPhase.SENT], and the
 * address book changes at the same moment. Only an error of the own side ends in another way, after the same time.
 *
 * @param ownOrigin the start of the address in the browser, for example `https://a.example`, or `null` when the app has none
 */
class FriendsViewModel(
    private val store: FriendsStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val ownOrigin: String? = null,
    private val sendingTime: Duration = SENDING_TIME,
) : ViewModel<FriendsState>(FriendsState(), dispatcher) {
    private var owner = store.state.value.owner

    /** The secret part of the link in the draft. It isn't in the state. */
    private var ticket: InviteTicket? = null

    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { show() } }
        scope.launch { store.load() }
    }

    /** Call it each time that the address book opens. The reason why a request in the draft wasn't sent stays, because the book can be closed when it comes. */
    fun refresh() {
        if (state.value.draft.phase != DraftPhase.CHECKING) show(problem = null)
        scope.launch { store.refresh() }
    }

    fun dismissProblem() {
        show(problem = null)
    }

    fun typeRecipient(text: String) {
        if (state.value.draft.phase == DraftPhase.SENDING) return
        ticket = null
        show(RequestDraft(text), problem = null)
    }

    /** Reads the text. It sends nothing, and it never says whether the address exists. */
    fun checkRecipient() {
        val draft = state.value.draft
        if (draft.phase != DraftPhase.WRITING) return
        val own = store.state.value.friends?.ownAddress ?: return show(problem = Problem(ProblemKind.UNAVAILABLE, ClientMessages.friendsNoAddressBook()))
        val ownDomain = own.substringAfter('@', "").ifEmpty { null }
        val recipient = when (val result = readRecipient(draft.text, ownDomain)) {
            is Validation.Invalid -> return show(draft.copy(problem = result.toMessage()), problem = null)
            is Validation.Valid -> result.value
        }
        if (recipient.address == own) return show(draft.copy(problem = ClientMessages.friendsOwnAddress()), problem = null)
        val isHere = recipient.address.substringAfter('@', "").ifEmpty { null } == ownDomain
        if (!isHere && !state.value.otherInstancesAllowed) {
            ticket = null
            return show(draft.copy(problem = ClientMessages.friendsNoContact()), problem = null)
        }
        show(draft.copy(phase = DraftPhase.CHECKING, recipient = recipient, problem = null), problem = null)
    }

    private fun readRecipient(text: String, ownDomain: String?): Validation<Recipient> {
        ticket = null
        fun complete(address: FriendAddress) = address.copy(domain = address.domain ?: ownDomain).toString()
        if ("://" !in text && '#' !in text) {
            return when (val address = FriendAddress.parse(text)) {
                is Validation.Valid -> Validation.Valid(Recipient(complete(address.value)))
                is Validation.Invalid -> address
            }
        }
        return when (val link = InviteLink.parse(text, ownDomain)) {
            is Validation.Valid -> link.value.let {
                ticket = InviteTicket(it.code, it.keyId)
                Validation.Valid(Recipient(complete(it.address), isInvite = true, foreignOrigin = it.origin.takeIf { start -> start != ownOrigin }))
            }

            is Validation.Invalid -> link
        }
    }

    /** Goes back from the check to the text. */
    fun changeRecipient() {
        val draft = state.value.draft
        if (draft.phase == DraftPhase.CHECKING) show(RequestDraft(draft.text), problem = null)
    }

    /** Takes an empty card. */
    fun clearDraft() {
        if (state.value.draft.phase == DraftPhase.SENDING) return
        ticket = null
        show(RequestDraft(), problem = null)
    }

    /** Sends the request in the draft. */
    fun sendRequest() {
        val draft = state.value.draft
        val recipient = draft.recipient ?: return
        if (draft.phase != DraftPhase.CHECKING) return
        val invite = ticket
        val owner = owner
        val pending = draft.copy(phase = DraftPhase.SENDING)
        show(pending, problem = null)
        scope.launch {
            val error = store.change(atLeast = sendingTime) { sendRequest(recipient.address, invite) }
            // The next reader has an own draft.
            if (owner != store.state.value.owner) return@launch
            if (error == null || error.isResultUnknown && knows(recipient.address)) {
                ticket = null
                show(RequestDraft(phase = DraftPhase.SENT, recipient = recipient), problem = null)
            } else {
                show(draft, error.toFriendProblem(tooManyRequests()))
            }
        }
    }

    /** After an unknown result, the server can have the request. */
    private fun knows(address: String): Boolean {
        val stored = store.state.value
        val friends = stored.friends?.takeIf { stored.loading == Loading.Done } ?: return false
        return friends.friends.any { it.address == address } || friends.sentRequests.any { it.address == address }
    }

    private fun tooManyRequests(): Message {
        val friends = store.state.value.friends ?: return ClientMessages.problemPause()
        val isFull = friends.friends.size + friends.sentRequests.size >= FriendLimits.MAX_FRIENDS
        return if (isFull) ClientMessages.friendsFriendLimit(FriendLimits.MAX_FRIENDS) else ClientMessages.friendsRequestLimit(FriendLimits.MAX_REQUESTS_PER_DAY)
    }

    /** Takes a sent request back. When the other user accepted it before, the card becomes a friend. */
    fun cancelRequest(requestId: String) {
        change(isDone = { it.error?.code == ApiErrorCode.ALREADY_FRIENDS }) { cancelRequest(requestId) }
    }

    /**
     * Accepts a request in [FriendsState.received].
     *
     * @param confirmedKeyId the [NewLock.offeredKeyId] that the user saw, for a letter with a new lock
     */
    fun accept(letterId: String, confirmedKeyId: String? = null) {
        change { acceptLetter(letterId, confirmedKeyId) }
    }

    /** The other user never learns it, and the user can't see it later (P-059). */
    fun decline(letterId: String) {
        change { declineLetter(letterId) }
    }

    /** Ends the friendship at once. It has no undo, because the friend could still visit in this time. */
    fun removeFriend(friendId: String) {
        change { removeFriend(friendId) }
    }

    /** @param confirmedKeyId the [NewLock.offeredKeyId] that the user saw */
    fun confirmNewLock(id: String, confirmedKeyId: String) {
        change { confirmNewLock(id, confirmedKeyId) }
    }

    /** Also ends the friendship and the requests with this address. */
    fun blockAddress(address: String) {
        change { addBlock(BlockTarget.Address(address)) }
    }

    /** Blocks the domain with all names under it. */
    fun blockDomain(domain: String) {
        change { addBlock(BlockTarget.Domain(domain)) }
    }

    /** No friendship returns. */
    fun unblock(blockId: String) {
        change { removeBlock(blockId) }
    }

    private fun change(isDone: (GatewayException) -> Boolean = { false }, send: suspend FriendsApi.() -> Friends) {
        show(problem = null)
        val owner = owner
        scope.launch {
            val error = store.change(send = send)?.takeUnless { it.isGone || isDone(it) } ?: return@launch
            if (owner == store.state.value.owner) show(problem = error.toFriendProblem())
        }
    }

    private fun show(draft: RequestDraft = state.value.draft, problem: Problem? = state.value.problem) {
        val stored = store.state.value
        if (stored.owner != owner) {
            owner = stored.owner
            ticket = null
            mutableState.value = FriendsState(stored.loading)
            return
        }
        val friends = stored.friends
        mutableState.value = FriendsState(
            loading = stored.loading,
            ownAddress = friends?.ownAddress,
            otherInstancesAllowed = friends?.otherInstancesAllowed ?: true,
            cards = friends?.cards().orEmpty(),
            received = friends?.requests().orEmpty(),
            blocks = friends?.blocks.orEmpty(),
            draft = draft,
            problem = problem,
        )
    }

    companion object {
        /** The length of the motion that hides the time of the answer. */
        val SENDING_TIME: Duration = 1.seconds
    }
}

private fun Friends.cards(): List<AddressCard> {
    val cards = friends.map { it.name() to it.toCard() } +
        sentRequests.filter { it.state != SentRequestState.INVITE_NOT_VALID }.map { it.address to it.toCard() }
    return cards.sortedWith(compareBy({ it.first.lowercase() }, { it.second.address })).map { it.second }
}

private fun Friend.name(): String = displayName.trim().ifEmpty { address }

private fun Friend.toCard() = AddressCard.OfFriend(
    id = id,
    address = address,
    displayName = name(),
    condition = when (condition) {
        FriendCondition.OPEN -> CardCondition.OPEN
        FriendCondition.WAITING -> CardCondition.WAITING
        FriendCondition.NEW_LOCK -> CardCondition.NEW_LOCK
        FriendCondition.NOT_AVAILABLE -> CardCondition.NOT_AVAILABLE
        FriendCondition.PAUSED, FriendCondition.UNKNOWN -> CardCondition.PAUSED
    },
    newLock = newLock,
)

private fun SentRequest.toCard() = AddressCard.Sent(id, address, sentAt, expiresAt, newLock)
