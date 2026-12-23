package io.github.mr3zee.artlibrary.federation.friends

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.domain.DomainPattern
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.domain.isInviteCode
import io.github.mr3zee.artlibrary.domain.validateInstanceDomain
import io.github.mr3zee.artlibrary.domain.validateUserName
import io.github.mr3zee.artlibrary.federation.ErrorKind
import io.github.mr3zee.artlibrary.federation.fail
import io.github.mr3zee.artlibrary.federation.friends.FriendStore.lockAccounts
import io.github.mr3zee.artlibrary.federation.instance.Instance
import io.github.mr3zee.artlibrary.federation.invalid
import io.github.mr3zee.artlibrary.federation.notFound
import io.github.mr3zee.artlibrary.federation.nowInMicros
import io.github.mr3zee.artlibrary.federation.orInvalid
import io.github.mr3zee.artlibrary.federation.parseId
import kotlin.time.Clock
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Instant
import kotlin.uuid.Uuid
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Longer than a normal lookup, and too short for a user to see. */
private val LOOKUP_TIME = 20.milliseconds

/** A friend on this instance whose library the account can visit. */
internal class VisitedFriend(val recordId: Uuid, val ownerId: Uuid, val displayName: String)

/**
 * The friendships of the accounts. `friends.proto` has the rules and the order of the errors.
 *
 * A call to [accounts] never runs inside a transaction. The transaction after it checks everything again.
 */
internal class Friends(
    private val database: ServiceDatabase,
    private val accounts: AccountDirectory,
    private val instance: Instance,
    private val clock: Clock,
) {
    suspend fun get(accountId: String): FriendsView {
        val me = account(accountId)
        return database.query { view(me, clock.nowInMicros()) }
    }

    suspend fun sendRequest(accountId: String, to: FriendAddress, invite: InviteTicket?): FriendsView {
        val address = localForm(to)
        if (invite != null && !(isInviteCode(invite.code) && invite.keyId?.let(::isInviteCode) != false)) {
            invalid("The invite link isn't complete. Copy it again.")
        }
        val me = account(accountId)
        if (address == me.address) invalid("This is your own address.")
        if (address.domain != null) return sendToOtherInstance(me, address, hasInvite = invite != null)

        val first = database.query { nextStep(me, address, invite != null, clock.nowInMicros()) }
        if (first is NextStep.Nothing) return database.query { view(me, clock.nowInMicros()) }
        // Only now, after all checks of the sender: neither an error nor its time can tell anything about the recipient.
        val friend = findRecipient(address.userName)
        return change(me, address.userName) { now ->
            when (val step = nextStep(me, address, invite != null, now)) {
                NextStep.Nothing -> Unit
                is NextStep.Accept -> accept(me, step.request, checkNotNull(friend))
                is NextStep.Send -> {
                    FriendStore.endExpired(me.id, now)
                    step.replaced?.let { FriendStore.save(it.end(now)) }
                    deliver(me, newRequest(me, address, friend?.id, now), friend, invite, now)
                }
            }
        }
    }

    /**
     * Takes [LOOKUP_TIME] with and without an account (P-046). The answer NOT_FOUND of `library` alone is about 0.1 ms slower
     * than an account. The timer starts before the call, because a delay after it rounds the time and keeps a part of the
     * difference.
     */
    private suspend fun findRecipient(userName: String): LocalAccount? = coroutineScope {
        launch { delay(LOOKUP_TIME) }
        accounts.byUserName(userName)
    }

    /** The request waits until it expires. No code sends it to the other instance, and the invite isn't stored. */
    private suspend fun sendToOtherInstance(me: LocalAccount, address: FriendAddress, hasInvite: Boolean): FriendsView =
        change(me) { now ->
            val step = nextStep(me, address, hasInvite, now)
            if (step !is NextStep.Send) return@change
            FriendStore.endExpired(me.id, now)
            step.replaced?.let { FriendStore.save(it.end(now)) }
            FriendStore.save(newRequest(me, address, recipientId = null, now))
        }

    private sealed interface NextStep {
        data object Nothing : NextStep
        class Accept(val request: Friendship) : NextStep
        class Send(val replaced: Friendship?) : NextStep
    }

    /** Checks a new request with the data of the sender only. The order is the one in `friends.proto`. */
    private fun nextStep(me: LocalAccount, to: FriendAddress, hasInvite: Boolean, now: Instant): NextStep {
        val own = FriendStore.live(me.id, to, now)
        if (own?.state == FriendshipState.ACTIVE) {
            fail(ErrorKind.ALREADY_EXISTS, "You are friends with ${complete(to)} already.")
        }
        if (FriendStore.isBlocked(me.id, to)) {
            fail(ErrorKind.WRONG_STATE, "You block ${complete(to)}. Remove the block first.")
        }
        checkContact(me, to)
        if (own != null && own.isOpenRequest) {
            checkFriendLimit(me, now)
            return NextStep.Accept(own)
        }
        if (own?.state == FriendshipState.SENT) {
            if (!hasInvite) return NextStep.Nothing
        } else {
            checkFriendLimit(me, now)
        }
        val today = FriendStore.countRequestsAfter(me.id, now - 24.hours)
        if (today >= FriendLimits.MAX_REQUESTS_PER_DAY) {
            fail(ErrorKind.LIMIT_REACHED, "You sent $today requests in the last 24 hours. Try again tomorrow.")
        }
        return NextStep.Send(own)
    }

    /**
     * Stores the request, and gives it to the recipient. The statements are the same for each [friend], also for none,
     * until both users agree (P-046).
     */
    private fun deliver(me: LocalAccount, request: Friendship, friend: LocalAccount?, invite: InviteTicket?, now: Instant) {
        val friendId = friend?.id ?: NOBODY
        val inviteKey = invite?.let { InviteCodes.key(fullAddress(request.friend), it.code) }
        FriendStore.endExpired(friendId, now)
        val recipient = Recipient(
            accountId = friendId,
            record = FriendStore.live(friendId, me.address, now),
            isBlocking = FriendStore.isBlocked(friendId, me.address),
            hasInvite = inviteKey != null && FriendStore.hasInvite(friendId, inviteKey, now),
            friends = FriendStore.countFriends(friendId, now),
            waiting = FriendStore.countWaiting(friendId, now),
        )
        val theirs = recipient.receive(FriendRequest(request.friendshipId, me, now))
        val isActive = friend != null && theirs.state == FriendshipState.ACTIVE
        FriendStore.save(if (isActive) request.activate(request.friendshipId, friend) else request)
        FriendStore.save(theirs)
        if (isActive && recipient.hasInvite) {
            FriendStore.removeInvite(checkNotNull(inviteKey))
            FriendStore.addInviteUsedLetter(friendId, me, now)
        }
    }

    suspend fun cancelRequest(accountId: String, requestId: String): FriendsView =
        changeRecord(accountId, requestId, "This request doesn't exist.") { record, now ->
            if (record.state == FriendshipState.ACTIVE && record.isOwnRequest) {
                fail(ErrorKind.ALREADY_EXISTS, "${complete(record.friend)} accepted your request.")
            }
            if (record.state != FriendshipState.SENT) notFound("This request doesn't exist.")
            endBoth(record, now)
        }

    suspend fun removeFriend(accountId: String, friendId: String): FriendsView =
        changeRecord(accountId, friendId, "This friend doesn't exist.") { record, now ->
            if (record.state != FriendshipState.ACTIVE) notFound("This friend doesn't exist.")
            endBoth(record, now)
        }

    suspend fun acceptLetter(accountId: String, letterId: String, confirmedKeyId: String?): FriendsView {
        val me = account(accountId)
        val id = parseId(letterId) ?: letterNotFound()
        val first = database.query { letterRequest(me, id, confirmedKeyId, clock.nowInMicros()) }
        val friend = first.friendAccountId?.let { accounts.byId(it) } ?: letterNotFound()
        return change(me, friend.userName) { now ->
            val request = letterRequest(me, id, confirmedKeyId, now)
            checkContact(me, request.friend)
            checkFriendLimit(me, now)
            accept(me, request, friend)
        }
    }

    private fun letterRequest(me: LocalAccount, id: Uuid, confirmedKeyId: String?, now: Instant): Friendship {
        val record = FriendStore.liveById(me.id, id, now)?.takeIf { it.state == FriendshipState.RECEIVED }
        if (record == null) {
            if (FriendStore.hasLetter(me.id, id)) fail(ErrorKind.WRONG_STATE, "This letter isn't a request.")
            letterNotFound()
        }
        // A user of this instance has no lock, so the letter has no key to confirm.
        if (confirmedKeyId != null) lockChanged()
        return record
    }

    suspend fun declineLetter(accountId: String, letterId: String): FriendsView {
        val me = account(accountId)
        val id = parseId(letterId) ?: letterNotFound()
        return change(me) { now ->
            val record = FriendStore.liveById(me.id, id, now)?.takeIf { it.state == FriendshipState.RECEIVED }
            if (record != null) FriendStore.save(record.decline())
            else if (!FriendStore.removeLetter(me.id, id)) letterNotFound()
        }
    }

    /** No record has a key, so no entry has a new lock. */
    suspend fun confirmNewLock(accountId: String, id: String): FriendsView =
        changeRecord(accountId, id, "This friend doesn't exist.") { record, _ ->
            if (record.state != FriendshipState.ACTIVE && record.state != FriendshipState.SENT) {
                notFound("This friend doesn't exist.")
            }
            lockChanged()
        }

    suspend fun createInvite(accountId: String): NewInvite {
        val me = account(accountId)
        val code = InviteCodes.create()
        return database.write {
            lockAccounts(setOf(me.userName))
            val now = clock.nowInMicros()
            if (FriendStore.countInvites(me.id, now) >= FriendLimits.MAX_OPEN_INVITES) {
                fail(ErrorKind.LIMIT_REACHED, "You have ${FriendLimits.MAX_OPEN_INVITES} open invite links.")
            }
            val expiresAt = now + FriendLimits.INVITE_LIFETIME
            FriendStore.addInvite(me.id, InviteCodes.key(fullAddress(me.address), code), expiresAt)
            NewInvite(me.userName, code, expiresAt)
        }
    }

    suspend fun blockAddress(accountId: String, target: FriendAddress): FriendsView {
        val address = localForm(target)
        val me = account(accountId)
        if (address == me.address) invalid("This is your own address.")
        return change(me, address.userName.takeIf { address.domain == null }) { now ->
            val isNew = addBlock(me, BlockTarget(address.userName, address.domain))
            if (!isNew) return@change
            // Only a user of this instance can have sent a letter.
            if (address.domain == null) FriendStore.removeLettersFrom(me.id, address.userName)
            FriendStore.live(me.id, address, now)?.let { endForBlock(it, now) }
        }
    }

    suspend fun blockDomain(accountId: String, target: String): FriendsView {
        val domain = validateInstanceDomain(target).orInvalid()
        if (domain == instance.domain) invalid("This is the domain of your own instance.")
        val me = account(accountId)
        val pattern = DomainPattern(domain, withSubdomains = true)
        return change(me) { now ->
            if (!addBlock(me, BlockTarget(userName = null, domain))) return@change
            FriendStore.allLive(me.id, now)
                .filter { it.friend.domain?.let(pattern::matches) == true }
                .forEach { endForBlock(it, now) }
        }
    }

    /** Returns false when the account has the block already. */
    private fun addBlock(me: LocalAccount, target: BlockTarget): Boolean {
        val blocks = FriendStore.blocks(me.id)
        if (blocks.any { it.target == target }) return false
        if (blocks.size >= FriendLimits.MAX_BLOCKS) {
            fail(ErrorKind.LIMIT_REACHED, "You have ${FriendLimits.MAX_BLOCKS} blocks.")
        }
        FriendStore.addBlock(me.id, target)
        return true
    }

    private fun endForBlock(record: Friendship, now: Instant) = when (record.state) {
        FriendshipState.SENT, FriendshipState.ACTIVE -> endBoth(record, now)
        // The sender of a waiting request must not learn about the block.
        else -> FriendStore.save(record.end(now))
    }

    suspend fun removeBlock(accountId: String, blockId: String): FriendsView {
        val me = account(accountId)
        return change(me) {
            val id = parseId(blockId)
            if (id == null || !FriendStore.removeBlock(me.id, id)) notFound("This block doesn't exist.")
        }
    }

    // Visits.

    /** Returns `null` when the account has no active friendship with this ID. */
    suspend fun visitedFriend(accountId: String, friendId: String): VisitedFriend? {
        val account = parseId(accountId) ?: return null
        val id = parseId(friendId) ?: return null
        val record = database.query { FriendStore.liveById(account, id, clock.nowInMicros()) }
        if (record?.state != FriendshipState.ACTIVE) return null
        return VisitedFriend(record.id, record.friendAccountId ?: return null, checkNotNull(record.displayName))
    }

    /** Writes only a new name. So a visit leaves no trace in the database (P-049). */
    suspend fun updateDisplayName(friend: VisitedFriend, name: String) {
        if (name != friend.displayName) database.write { FriendStore.updateDisplayName(friend.recordId, name) }
    }

    /** Each batch is one transaction. */
    suspend fun cleanUp() {
        val now = clock.nowInMicros()
        do {
            val hasMore = database.write { FriendStore.cleanUp(now) }
        } while (hasMore)
    }

    // Parts of the actions.

    /** Runs [action] with the locks of the account and of the user [friendUserName] on this instance. */
    private suspend fun change(me: LocalAccount, friendUserName: String? = null, action: (now: Instant) -> Unit): FriendsView =
        database.write {
            lockAccounts(setOfNotNull(me.userName, friendUserName))
            // After the lock: the time never goes back between two changes of one record.
            val now = clock.nowInMicros()
            action(now)
            view(me, now)
        }

    private suspend fun changeRecord(
        accountId: String,
        recordId: String,
        notFound: String,
        action: (record: Friendship, now: Instant) -> Unit,
    ): FriendsView {
        val me = account(accountId)
        val id = parseId(recordId) ?: notFound(notFound)
        // The address of a record never changes. The transaction needs it for the lock.
        val address = database.query { FriendStore.liveById(me.id, id, clock.nowInMicros()) }?.friend ?: notFound(notFound)
        return change(me, address.userName.takeIf { address.domain == null }) { now ->
            action(FriendStore.liveById(me.id, id, now) ?: notFound(notFound), now)
        }
    }

    private fun accept(me: LocalAccount, request: Friendship, friend: LocalAccount) {
        val theirs = checkNotNull(FriendStore.byFriendshipId(friend.id, request.friendshipId)) { "The sender has no request" }
        check(theirs.state == FriendshipState.SENT) { "The request of the sender is ${theirs.state}" }
        FriendStore.save(request.activate(request.friendshipId, friend))
        FriendStore.save(theirs.activate(request.friendshipId, me))
    }

    /** Ends the own record, and the other user gets the message. The work is the same for each recipient of a request (P-046). */
    private fun endBoth(record: Friendship, now: Instant) {
        FriendStore.save(record.end(now))
        if (record.friend.domain != null) return
        FriendStore.byFriendshipId(record.friendAccountId ?: NOBODY, record.friendshipId)
            ?.let { FriendStore.save(it.receiveEnd(now)) }
    }

    private fun view(me: LocalAccount, now: Instant): FriendsView {
        val (records, letters) = FriendStore.entries(me.id, now)
        return FriendsView(
            ownUserName = me.userName,
            otherInstancesAllowed = instance.allowsOtherInstances(me.id),
            friends = records.filter { it.state == FriendshipState.ACTIVE },
            sentRequests = records.filter { it.state == FriendshipState.SENT },
            letters = letters,
            blocks = FriendStore.blocks(me.id),
        )
    }

    private fun checkFriendLimit(me: LocalAccount, now: Instant) {
        if (FriendStore.countFriends(me.id, now) >= FriendLimits.MAX_FRIENDS) {
            fail(ErrorKind.LIMIT_REACHED, "You have ${FriendLimits.MAX_FRIENDS} friends and sent requests.")
        }
    }

    private fun checkContact(me: LocalAccount, address: FriendAddress) {
        if (address.domain?.let { !instance.allowsContact(me.id, it) } == true) {
            fail(ErrorKind.FORBIDDEN, "Your administrator doesn't allow contact with ${address.domain}.")
        }
    }

    /** Checks the address. The result has no domain for a user of this instance. */
    private fun localForm(address: FriendAddress): FriendAddress {
        val name = validateUserName(address.userName).orInvalid()
        val domain = address.domain?.let { validateInstanceDomain(it).orInvalid() }
        return FriendAddress(name, domain.takeIf { it != instance.domain })
    }

    private fun fullAddress(address: FriendAddress) = address.copy(domain = address.domain ?: instance.domain)

    private fun complete(address: FriendAddress): String = fullAddress(address).toString()

    private val LocalAccount.address get() = FriendAddress(userName, domain = null)

    private suspend fun account(accountId: String): LocalAccount =
        parseId(accountId)?.let { accounts.byId(it) } ?: notFound("This account doesn't exist.")

    private fun letterNotFound(): Nothing = notFound("This letter doesn't exist.")

    private fun lockChanged(): Nothing =
        fail(ErrorKind.LOCK_CHANGED, "The lock changed again. Compare the new key before you continue.")
}
