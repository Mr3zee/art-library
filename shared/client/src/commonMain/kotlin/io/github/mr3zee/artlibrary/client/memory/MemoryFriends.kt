package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.InstanceRule
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.Friend
import io.github.mr3zee.artlibrary.api.friends.FriendBlock
import io.github.mr3zee.artlibrary.api.friends.FriendCondition
import io.github.mr3zee.artlibrary.api.friends.FriendInvite
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.api.friends.InviteState
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.Letter
import io.github.mr3zee.artlibrary.api.friends.LetterKind
import io.github.mr3zee.artlibrary.api.friends.NewLock
import io.github.mr3zee.artlibrary.api.friends.OwnInvite
import io.github.mr3zee.artlibrary.api.friends.SentRequest
import io.github.mr3zee.artlibrary.api.friends.SentRequestState
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.domain.DomainPattern
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.domain.InviteLink
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.isInviteCode
import io.github.mr3zee.artlibrary.domain.validateInstanceDomain
import kotlin.random.Random
import kotlin.time.Duration
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Instant

/** The address of the web app in the links. */
internal const val PUBLIC_URL = "http://localhost:8480"

/** The states of "Messages and states" in `docs/federation.md`. A record that ended is not in the memory. */
internal enum class FriendshipState { SENT, RECEIVED, DECLINED, CONFIRMING, ACTIVE }

/** The record of one account for one address. [address] has no domain for a user of this instance. */
internal class FriendRecord(
    val id: String,
    val number: Int,
    val accountId: String,
    val address: FriendAddress,
    var state: FriendshipState,
    var displayName: String,
    val startedAt: Instant,
    var expiresAt: Instant?,
    /** The key of the other instance for this friendship. `null` for a user of this instance. */
    var keyId: String?,
    /** The account sent the request, so [id] is the ID of a sent request. */
    val isOwnRequest: Boolean,
) {
    /** The sender canceled the declined request. */
    var isCanceled = false
    var isNotAvailable = false

    /** Only for a request with an invite that isn't valid. */
    var endedAt: Instant? = null

    /** The key ID of the invite link, until the request arrives at the other instance. */
    var inviteKeyId: String? = null

    /** The first time that the other instance showed another key than the one of the link. */
    var linkMissedAt: Instant? = null

    /** The other instance said that the friendship is paused. */
    var isPausedByPeer = false

    val isFriend get() = state == FriendshipState.ACTIVE || state == FriendshipState.CONFIRMING
}

/** A letter that isn't a record in the state RECEIVED: a request for an existing record, or a used invite. */
internal class MemoryLetter(
    val id: String,
    val number: Int,
    val accountId: String,
    val kind: LetterKind,
    val address: FriendAddress,
    val displayName: String,
    val receivedAt: Instant,
    val expiresAt: Instant?,
)

private class MemoryBlock(val accountId: String, val block: FriendBlock)
private class MemoryInvite(val id: String, val accountId: String, val code: String, val createdAt: Instant, val expiresAt: Instant) {
    var isUsed = false
}

/** The friendships, the rules, and the sharing of all accounts. It has the rules of the `federation` service. */
internal class MemoryFriends(private val state: MemoryState, val ownDomain: String?) {
    val records = mutableListOf<FriendRecord>()
    private val letters = mutableListOf<MemoryLetter>()
    private val blocks = mutableListOf<MemoryBlock>()
    private val invites = mutableListOf<MemoryInvite>()

    /** Requests with an invite link that isn't valid. They are no records, and only their sender sees them (P-058). */
    private val invalidInvites = mutableListOf<FriendRecord>()

    /** The times of the sent requests by account ID. */
    private val sentTimes = mutableMapOf<String, List<Instant>>()

    val instances = SimulatedInstances(state, this)

    var mode = if (ownDomain == null) FederationMode.OFF else FederationMode.OPEN
    val rules = mutableListOf<InstanceRule>()
    val disabledAccounts = mutableSetOf<String>()

    /** The switches of the accounts that saved them. */
    val switches = mutableMapOf<String, SharingSwitches>()

    /** The user confirmed the card "What friends see". */
    fun isReviewed(accountId: String): Boolean = accountId in switches

    /** The accounts with the letter that friends exist now. A new account has none. */
    val friendsLetters = mutableSetOf<String>()

    var ownKeyNumber = 1
        private set

    /** The first key is older than each letter. */
    var ownKeySince = state.clock.now() - 1.days
        private set

    fun changeOwnKey() {
        ownKeyNumber++
        ownKeySince = state.clock.now()
    }

    val ownKeyId: String? get() = ownDomain?.let { keyIdOf(it, ownKeyNumber) }

    fun account(accountId: String): MemoryAccount = state.accounts.values.first { it.account.id == accountId }

    fun view(accountId: String): Friends {
        update()
        val own = records.filter { it.accountId == accountId }
        val received = own.filter { it.state == FriendshipState.RECEIVED }.map { it.number to it.toLetter() }
        val others = letters.filter { it.accountId == accountId }.map { it.number to it.toLetter() }
        return Friends(
            ownAddress = FriendAddress(account(accountId).account.userName, ownDomain).toString(),
            otherInstancesAllowed = mode != FederationMode.OFF && accountId !in disabledAccounts,
            friends = own.filter { it.isFriend }.map { it.toFriend() },
            sentRequests = (own.filter { it.state == FriendshipState.SENT } + invalidInvites.filter { it.accountId == accountId })
                .sortedBy { it.number }.map { it.toSentRequest() },
            letters = (received + others).sortedBy { it.first }.map { it.second },
            blocks = blocks.filter { it.accountId == accountId }.map { it.block },
            invites = invites.filter { it.accountId == accountId }.map {
                val state = if (it.isUsed) InviteState.USED else InviteState.OPEN
                OwnInvite(it.id, it.createdAt, it.expiresAt, hint = it.code.takeLast(4), state)
            },
        )
    }

    /** Ends everything that expired, and finishes the confirmations that the other instance can get now. */
    fun update() {
        val now = state.clock.now()
        for (list in listOf(records, invalidInvites)) list.removeAll { record -> record.expiresAt?.let { it <= now } == true }
        letters.removeAll { letter -> letter.expiresAt?.let { it <= now } == true }
        invites.removeAll { it.expiresAt <= now }
        records.filter { it.state == FriendshipState.SENT && it.inviteKeyId != null }.forEach(::checkInvite)
        for (record in records) {
            if (record.state == FriendshipState.CONFIRMING && record.canSendMessages()) record.activate()
        }
    }

    /**
     * The other instance shows its key before it gets the request. Without the key of the link, it gets nothing. The request ends when the
     * instance shows another key again, at least 1 hour later.
     */
    fun checkInvite(record: FriendRecord) {
        val domain = checkNotNull(record.address.domain)
        if (!instances.isOnline(domain)) return
        if (!record.hasUnconfirmedLink()) {
            record.inviteKeyId = null
            return
        }
        val now = state.clock.now()
        val missedAt = record.linkMissedAt ?: now.also { record.linkMissedAt = it }
        if (now < missedAt + 1.hours) return
        records.remove(record)
        record.endedAt = now
        invalidInvites += record
    }

    /** The two checks of the key in the link are over. For the demo. */
    fun endInvalidInvite(accountId: String, address: String) {
        val record = record(accountId, readAddress(address)) ?: return
        record.linkMissedAt = state.clock.now() - 1.hours
        checkInvite(record)
    }

    fun forgetSentTimes(accountId: String) {
        sentTimes -= accountId
    }

    private fun FriendRecord.hasUnconfirmedLink(): Boolean = inviteKeyId?.let { !isKeyOf(address, it) } == true

    private fun isKeyOf(address: FriendAddress, keyId: String) = address.domain?.let(instances::keyId) == keyId

    private fun removeInvalidInvites(accountId: String, address: FriendAddress) {
        invalidInvites.removeAll { it.accountId == accountId && it.address == address }
    }

    private fun FriendRecord.canSendMessages(): Boolean {
        val domain = address.domain ?: return true
        return newLock() == null && isAllowed(accountId, domain) && instances.isOnline(domain)
    }

    private fun FriendRecord.activate() {
        state = FriendshipState.ACTIVE
        expiresAt = null
    }

    /** The rules of the administrator for the contact with [domain]. */
    fun isAllowed(accountId: String, domain: String): Boolean {
        fun isOn(list: RuleList) = rules.any { rule ->
            rule.list == list && (DomainPattern.parse(rule.pattern) as Validation.Valid).value.matches(domain)
        }
        return mode != FederationMode.OFF && accountId !in disabledAccounts && !isOn(RuleList.BLOCK) &&
            (mode != FederationMode.ALLOWLIST || isOn(RuleList.ALLOW))
    }

    fun record(accountId: String, address: FriendAddress): FriendRecord? =
        records.find { it.accountId == accountId && it.address == address }

    // Actions of the user. Each one checks first and changes later, so a call that fails changes nothing.

    fun sendRequest(accountId: String, addressText: String, invite: InviteTicket?) {
        update()
        val address = readAddress(addressText)
        if (invite != null && !(isInviteCode(invite.code) && invite.keyId?.let(::isInviteCode) != false)) {
            badRequest("The invite link isn't complete. Copy it again.")
        }
        if (address == account(accountId).localAddress()) invalidAddress("This is your own address.", ApiErrorReason.OWN_ADDRESS)

        var record = record(accountId, address)
        if (record?.isFriend == true) {
            if (record.state == FriendshipState.CONFIRMING) return
            conflict(ApiErrorCode.ALREADY_FRIENDS, "You are friends with ${address.complete()} already.")
        }
        if (isBlocked(accountId, address)) {
            conflict(ApiErrorCode.ADDRESS_BLOCKED, "You block ${address.complete()}. Remove the block first.")
        }
        checkContact(accountId, address)
        val isRequest = record?.state == FriendshipState.RECEIVED ||
            record?.state == FriendshipState.DECLINED && !record.isCanceled
        // A link never accepts the letter of an instance with another key.
        val isOtherKey = address.domain != null && invite?.keyId?.let { !isKeyOf(address, it) } == true
        if (record != null && isRequest && !isOtherKey) {
            if (record.newLock() != null) lockChanged()
            checkFriendLimit(accountId)
            return accept(record)
        }
        if (record?.state == FriendshipState.SENT) {
            if (invite == null) return
        } else {
            checkFriendLimit(accountId)
        }
        val now = state.clock.now()
        val today = sentTimes[accountId].orEmpty().filter { it > now - 24.hours }
        if (today.size >= FriendLimits.MAX_REQUESTS_PER_DAY) {
            fail(
                429,
                ApiErrorCode.TOO_MANY_REQUESTS,
                "You sent ${today.size} requests today. Try again tomorrow.",
                ApiErrorReason.REQUESTS_OF_THE_DAY,
                ApiErrorValues(max = FriendLimits.MAX_REQUESTS_PER_DAY),
            )
        }

        sentTimes[accountId] = today + now
        records.remove(record)
        if (record?.state == FriendshipState.RECEIVED) addRequestLetter(accountId, address, record.displayName)
        removeInvalidInvites(accountId, address)
        record = newRecord(accountId, address, FriendshipState.SENT, address.userName)
        if (address.domain == null) {
            receive(account(accountId).localAddress(), account(accountId).account.displayName, address.userName, invite?.code)
        } else {
            instances.receive(record, invite)
        }
    }

    /**
     * A request arrives for the user [recipient] of this instance. The sender never learns the result.
     *
     * The address of the sender has no domain for a user of this instance.
     */
    fun receive(sender: FriendAddress, senderName: String, recipient: String, code: String?) {
        val account = state.accounts[recipient]?.takeIf { !it.isOff }?.account ?: return
        if (isBlocked(account.id, sender)) return
        if (sender.domain?.let { !isAllowed(account.id, it) } == true) return

        val record = record(account.id, sender)
        val lock = record?.newLock()
        val invite = invites.find { it.code == code && it.accountId == account.id && !it.isUsed }
        val hasInvite = lock == null && invite != null && hasPlaceForFriend(account.id, record)
        when {
            record != null && (lock != null || record.state == FriendshipState.SENT && record.hasUnconfirmedLink()) ->
                addRequestLetter(account.id, sender, senderName)

            hasInvite -> {
                invite.isUsed = true
                removeRequestLetters(account.id, sender)
                // An own request keeps its ID. A friend who asks again starts a new friendship.
                if (record?.isFriend == true) records.remove(record)
                val request = record?.takeIf { !it.isFriend }
                    ?: newRecord(account.id, sender, FriendshipState.RECEIVED, senderName)
                request.displayName = senderName
                accept(request)
                letters += newLetter(account.id, LetterKind.INVITE_USED, sender, senderName, expiresAt = null)
            }

            record == null -> if (waitingRequests(account.id) < FriendLimits.MAX_WAITING_REQUESTS) {
                newRecord(account.id, sender, FriendshipState.RECEIVED, senderName)
            }

            record.state == FriendshipState.SENT -> accept(record.also { it.displayName = senderName })
            record.state == FriendshipState.RECEIVED -> {
                record.expiresAt = state.clock.now() + FriendLimits.REQUEST_LIFETIME
                record.displayName = senderName
            }

            record.state == FriendshipState.DECLINED -> record.isCanceled = false
            // The other instance lost the record. On one instance, both records always agree.
            else -> addRequestLetter(account.id, sender, senderName)
        }
    }

    fun cancelRequest(accountId: String, requestId: String) {
        update()
        if (invalidInvites.removeAll { it.accountId == accountId && it.id == requestId }) return
        val record = ownRecord(accountId, requestId) ?: notFound("This request doesn't exist.")
        if (record.isFriend && record.isOwnRequest) {
            conflict(ApiErrorCode.ALREADY_FRIENDS, "${record.address.complete()} accepted your request.")
        }
        if (record.state != FriendshipState.SENT) notFound("This request doesn't exist.")
        end(record)
    }

    fun acceptLetter(accountId: String, letterId: String, confirmedKeyId: String?) {
        update()
        val record = ownRecord(accountId, letterId)?.takeIf { it.state == FriendshipState.RECEIVED }
        val letter = letters.find { it.accountId == accountId && it.id == letterId }
        val address = record?.address ?: letter?.address ?: notFound("This letter doesn't exist.")
        if (letter?.kind == LetterKind.INVITE_USED) conflict(ApiErrorCode.CONFLICT, "This letter isn't a request.", ApiErrorReason.LETTER_IS_NO_REQUEST)
        val lock = if (record != null) record.newLock() else record(accountId, address)?.newLock()
        if (lock?.offeredKeyId != confirmedKeyId) lockChanged()
        checkContact(accountId, address)

        if (record != null) {
            checkFriendLimit(accountId)
            record.keyId = address.domain?.let(instances::keyId)
            accept(record)
        } else if (letter != null) {
            val old = record(accountId, address)
            if (old?.isFriend != true && old?.state != FriendshipState.SENT) checkFriendLimit(accountId)
            val id = if (old?.state == FriendshipState.SENT) old.id else letter.id
            letters.remove(letter)
            records.remove(old)
            accept(newRecord(accountId, address, FriendshipState.RECEIVED, letter.displayName, id, id == old?.id))
        }
    }

    fun declineLetter(accountId: String, letterId: String) {
        update()
        val record = ownRecord(accountId, letterId)?.takeIf { it.state == FriendshipState.RECEIVED }
        if (record != null) record.state = FriendshipState.DECLINED
        else if (!letters.removeAll { it.accountId == accountId && it.id == letterId }) notFound("This letter doesn't exist.")
    }

    fun removeFriend(accountId: String, friendId: String) {
        update()
        end(ownRecord(accountId, friendId)?.takeIf { it.isFriend } ?: notFound("This friend doesn't exist."))
    }

    fun confirmNewLock(accountId: String, id: String, confirmedKeyId: String) {
        update()
        val record = ownRecord(accountId, id)?.takeIf { it.isFriend || it.state == FriendshipState.SENT }
            ?: notFound("This friend doesn't exist.")
        if (record.address.domain?.let(instances::keyId) != confirmedKeyId) lockChanged()
        record.keyId = confirmedKeyId
    }

    /** @param age how long ago the account wrote the link. Only the demo has older ones */
    fun createInvite(accountId: String, age: Duration = Duration.ZERO): FriendInvite {
        update()
        if (invites.count { it.accountId == accountId && !it.isUsed } >= FriendLimits.MAX_OPEN_INVITES) {
            fail(
                429,
                ApiErrorCode.TOO_MANY_REQUESTS,
                "You have ${FriendLimits.MAX_OPEN_INVITES} open invite links.",
                ApiErrorReason.INVITES_FULL,
                ApiErrorValues(max = FriendLimits.MAX_OPEN_INVITES),
            )
        }
        val code = newCode()
        val createdAt = state.clock.now() - age
        val invite = MemoryInvite(state.nextId("invite"), accountId, code, createdAt, createdAt + FriendLimits.INVITE_LIFETIME)
        invites += invite
        val address = FriendAddress(account(accountId).account.userName, ownDomain)
        return FriendInvite(invite.id, InviteLink(address, code, ownKeyId).toText(PUBLIC_URL), invite.expiresAt)
    }

    fun revokeInvite(accountId: String, inviteId: String) {
        update()
        val invite = invites.find { it.accountId == accountId && it.id == inviteId } ?: notFound("This invite link doesn't exist.")
        if (invite.isUsed) conflict(ApiErrorCode.INVITE_USED, "Somebody used this invite link already, so you can't revoke it.")
        invites.remove(invite)
    }

    fun addBlock(accountId: String, target: BlockTarget) {
        update()
        val clean = when (target) {
            is BlockTarget.Address -> {
                val address = readAddress(target.address)
                if (address == account(accountId).localAddress()) invalidAddress("This is your own address.", ApiErrorReason.OWN_ADDRESS)
                BlockTarget.Address(address.complete())
            }

            is BlockTarget.Domain -> {
                val domain = validateInstanceDomain(target.domain).orBadRequest(ApiErrorCode.INVALID_ADDRESS)
                if (domain == ownDomain) invalidAddress("This is the domain of your own instance.", ApiErrorReason.OWN_DOMAIN)
                BlockTarget.Domain(domain)
            }
        }
        val own = blocks.filter { it.accountId == accountId }
        if (own.any { it.block.target == clean }) return
        if (own.size >= FriendLimits.MAX_BLOCKS) {
            fail(
                429,
                ApiErrorCode.TOO_MANY_REQUESTS,
                "You have ${FriendLimits.MAX_BLOCKS} blocks.",
                ApiErrorReason.BLOCKS_FULL,
                ApiErrorValues(max = FriendLimits.MAX_BLOCKS),
            )
        }

        blocks += MemoryBlock(accountId, FriendBlock(state.nextId("block"), clean))
        letters.removeAll { it.accountId == accountId && isBlocked(accountId, it.address) }
        invalidInvites.removeAll { it.accountId == accountId && isBlocked(accountId, it.address) }
        for (record in records.filter { it.accountId == accountId && isBlocked(accountId, it.address) }) {
            // The sender of a waiting request must not learn about the block.
            if (record.isFriend || record.state == FriendshipState.SENT) end(record) else records.remove(record)
        }
    }

    fun removeBlock(accountId: String, blockId: String) {
        if (!blocks.removeAll { it.accountId == accountId && it.block.id == blockId }) notFound("This block doesn't exist.")
    }

    /**
     * Ends the friendships of [account] and removes its data. A request or a block of another user keeps the name, because a change
     * would show that the account existed (P-046).
     */
    fun deleteAccount(account: MemoryAccount) {
        val id = account.account.id
        for (record in records.filter { it.accountId == id }) end(record)
        records.removeAll { it.address == account.localAddress() && it.state != FriendshipState.SENT }
        letters.removeAll { it.accountId == id }
        blocks.removeAll { it.accountId == id }
        invites.removeAll { it.accountId == id }
        invalidInvites.removeAll { it.accountId == id }
        sentTimes -= id
        switches -= id
        friendsLetters -= id
        disabledAccounts -= id
    }

    // Parts of the actions.

    /** Both users agreed. */
    private fun accept(record: FriendRecord) {
        removeInvalidInvites(record.accountId, record.address)
        if (record.address.domain != null) {
            record.state = FriendshipState.CONFIRMING
            record.expiresAt = state.clock.now() + FriendLimits.REQUEST_LIFETIME
            if (record.canSendMessages()) record.activate()
            return
        }
        val account = account(record.accountId).account
        val friend = state.accounts.getValue(record.address.userName).account
        val ownAddress = FriendAddress(account.userName, domain = null)
        val other = record(friend.id, ownAddress) ?: newRecord(friend.id, ownAddress, FriendshipState.SENT, account.displayName)
        record.displayName = friend.displayName
        other.displayName = account.displayName
        record.activate()
        other.activate()
    }

    /** The user of the record ends it, and the other side gets the message `EndFriendship`. */
    private fun end(record: FriendRecord) {
        remove(record)
        removeRequestLetters(record.accountId, record.address)
        if (record.address.domain != null) return
        val friend = state.accounts[record.address.userName]?.account ?: return
        endFromPeer(friend.id, account(record.accountId).localAddress())
    }

    /** The message `EndFriendship` of [sender] arrives. */
    fun endFromPeer(accountId: String, sender: FriendAddress) {
        removeRequestLetters(accountId, sender)
        val record = record(accountId, sender) ?: return
        when (record.state) {
            FriendshipState.DECLINED -> record.isCanceled = true
            // On one instance, the other user has an own sent request only when this request never arrived there.
            FriendshipState.SENT -> if (sender.domain != null) records.remove(record)
            FriendshipState.RECEIVED, FriendshipState.CONFIRMING, FriendshipState.ACTIVE -> remove(record)
        }
    }

    /** The letter about a used invite goes with the friendship. */
    private fun remove(record: FriendRecord) {
        records.remove(record)
        if (record.isFriend) letters.removeAll { it.accountId == record.accountId && it.address == record.address && it.kind == LetterKind.INVITE_USED }
    }

    private fun removeRequestLetters(accountId: String, address: FriendAddress) {
        letters.removeAll { it.accountId == accountId && it.address == address && it.kind != LetterKind.INVITE_USED }
    }

    private fun addRequestLetter(accountId: String, sender: FriendAddress, senderName: String) {
        // A second request of the same sender is the same letter.
        removeRequestLetters(accountId, sender)
        val isFriend = record(accountId, sender)?.isFriend == true
        val kind = if (isFriend) LetterKind.ASKS_AGAIN else LetterKind.FRIEND_REQUEST
        letters += newLetter(accountId, kind, sender, senderName, state.clock.now() + FriendLimits.REQUEST_LIFETIME)
    }

    private fun newLetter(
        accountId: String,
        kind: LetterKind,
        address: FriendAddress,
        displayName: String,
        expiresAt: Instant?,
    ) = MemoryLetter(
        state.nextId("letter"), state.nextNumber(), accountId, kind, address, displayName, state.clock.now(), expiresAt,
    )

    fun newRecord(
        accountId: String,
        address: FriendAddress,
        start: FriendshipState,
        displayName: String,
        id: String = state.nextId("friend"),
        isOwnRequest: Boolean = start == FriendshipState.SENT,
    ): FriendRecord {
        val now = state.clock.now()
        return FriendRecord(
            id = id,
            number = state.nextNumber(),
            accountId = accountId,
            address = address,
            state = start,
            displayName = displayName,
            startedAt = now,
            expiresAt = now + FriendLimits.REQUEST_LIFETIME,
            keyId = address.domain?.let(instances::keyId),
            isOwnRequest = isOwnRequest,
        ).also { records += it }
    }

    private fun ownRecord(accountId: String, id: String): FriendRecord? =
        records.find { it.accountId == accountId && it.id == id }

    private fun isBlocked(accountId: String, address: FriendAddress): Boolean = blocks.any { block ->
        block.accountId == accountId && when (val target = block.block.target) {
            is BlockTarget.Address -> target.address == address.complete()
            is BlockTarget.Domain ->
                address.domain?.let(DomainPattern(target.domain, withSubdomains = true)::matches) == true
        }
    }

    private fun countFriends(accountId: String): Int =
        records.count { it.accountId == accountId && (it.isFriend || it.state == FriendshipState.SENT) }

    private fun hasPlaceForFriend(accountId: String, record: FriendRecord?): Boolean =
        record?.state == FriendshipState.SENT || record?.isFriend == true || countFriends(accountId) < FriendLimits.MAX_FRIENDS

    private fun waitingRequests(accountId: String): Int =
        records.count { it.accountId == accountId && it.state == FriendshipState.RECEIVED }

    private fun checkFriendLimit(accountId: String) {
        if (countFriends(accountId) >= FriendLimits.MAX_FRIENDS) {
            fail(
                429,
                ApiErrorCode.TOO_MANY_REQUESTS,
                "You have ${FriendLimits.MAX_FRIENDS} friends and sent requests.",
                ApiErrorReason.FRIENDS_FULL,
                ApiErrorValues(max = FriendLimits.MAX_FRIENDS),
            )
        }
    }

    private fun checkContact(accountId: String, address: FriendAddress) {
        if (address.domain?.let { !isAllowed(accountId, it) } == true) {
            fail(403, ApiErrorCode.FEDERATION_NOT_ALLOWED, "Your administrator doesn't allow contact with ${address.domain}.")
        }
    }

    /** The result has no domain for a user of this instance. */
    private fun readAddress(text: String): FriendAddress =
        FriendAddress.parse(text).orBadRequest(ApiErrorCode.INVALID_ADDRESS).let { if (it.domain == ownDomain) it.copy(domain = null) else it }

    private fun FriendAddress.complete(): String = copy(domain = domain ?: ownDomain).toString()

    private fun MemoryAccount.localAddress() = FriendAddress(account.userName, domain = null)

    private fun FriendRecord.newLock(): NewLock? {
        val known = keyId ?: return null
        val domain = checkNotNull(address.domain)
        val offered = instances.keyId(domain)
        return if (known == offered) null else NewLock(known, offered, instances.keyChangedAt(domain))
    }

    /** The first condition that applies, in the order of `FriendCondition` in `friends.proto`. */
    fun condition(record: FriendRecord): FriendCondition {
        val domain = record.address.domain
            ?: return if (state.accounts[record.address.userName]?.isOff == true) FriendCondition.PAUSED else FriendCondition.OPEN
        return when {
            record.newLock() != null -> FriendCondition.NEW_LOCK
            record.isPausedByPeer || !isAllowed(record.accountId, domain) -> FriendCondition.PAUSED
            record.state == FriendshipState.CONFIRMING -> FriendCondition.WAITING
            record.isNotAvailable -> FriendCondition.NOT_AVAILABLE
            else -> FriendCondition.OPEN
        }
    }

    private fun FriendRecord.toSentRequest(): SentRequest {
        val isInvalid = this in invalidInvites
        return SentRequest(
            id = id,
            address = address.complete(),
            sentAt = startedAt,
            expiresAt = checkNotNull(expiresAt),
            newLock = if (isInvalid) null else newLock(),
            state = if (isInvalid) SentRequestState.INVITE_NOT_VALID else SentRequestState.SENT,
            endedAt = if (isInvalid) endedAt else null,
        )
    }

    private fun FriendRecord.toFriend() = Friend(id, address.complete(), displayName, condition(this), newLock())

    private fun FriendRecord.toLetter() =
        Letter(id, LetterKind.FRIEND_REQUEST, address.complete(), displayName, startedAt, newLock())

    private fun MemoryLetter.toLetter() = Letter(
        id = id,
        kind = kind,
        address = address.complete(),
        displayName = displayName,
        receivedAt = receivedAt,
        newLock = if (kind == LetterKind.INVITE_USED) null else record(accountId, address)?.newLock(),
    )
}

private fun invalidAddress(message: String, reason: ApiErrorReason): Nothing = fail(400, ApiErrorCode.INVALID_ADDRESS, message, reason)

private fun lockChanged(): Nothing =
    conflict(ApiErrorCode.LOCK_CHANGED, "The lock changed again. Compare the new key before you continue.")

private const val BASE32 = "abcdefghijklmnopqrstuvwxyz234567"

/** 26 characters of lowercase base32. */
internal fun newCode(random: Random = Random): String = CharArray(26) { BASE32[random.nextInt(BASE32.length)] }.concatToString()

/** The ID of the key with this number. It is always the same, so a screenshot of a demo doesn't change. */
internal fun keyIdOf(domain: String, number: Int): String = newCode(Random("$domain#$number".hashCode()))
