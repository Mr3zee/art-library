package io.github.mr3zee.artlibrary.federation.friends

import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.domain.DomainPattern
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.domain.isInviteCode
import io.github.mr3zee.artlibrary.domain.validateInstanceDomain
import io.github.mr3zee.artlibrary.domain.validateUserName
import io.github.mr3zee.artlibrary.federation.EqualTime
import io.github.mr3zee.artlibrary.federation.ErrorKind
import io.github.mr3zee.artlibrary.federation.fail
import io.github.mr3zee.artlibrary.federation.instance.Instance
import io.github.mr3zee.artlibrary.federation.instance.OwnKeys
import io.github.mr3zee.artlibrary.federation.invalid
import io.github.mr3zee.artlibrary.federation.lockAccounts
import io.github.mr3zee.artlibrary.federation.notFound
import io.github.mr3zee.artlibrary.federation.nowInMicros
import io.github.mr3zee.artlibrary.federation.orInvalid
import io.github.mr3zee.artlibrary.federation.parseId
import io.github.mr3zee.artlibrary.federation.peers.KnownPeers
import io.github.mr3zee.artlibrary.federation.peers.PeerKeys
import io.github.mr3zee.artlibrary.federation.peers.PeerStore
import io.github.mr3zee.artlibrary.federation.remote.InviteProof
import io.github.mr3zee.artlibrary.federation.remote.Outbox
import io.github.mr3zee.artlibrary.federation.remote.OutboxKind
import io.github.mr3zee.artlibrary.federation.shareDomains
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Instant
import kotlin.uuid.Uuid
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction

/** A friend on this instance whose library the account can visit. */
internal class VisitedFriend(val recordId: Uuid, val ownerId: Uuid, val ownerName: String, val displayName: String)

/**
 * What the friendships need for other instances.
 *
 * @property ownKeys `null` for an instance without a domain
 * @property onNewMessage the outbox has a new message
 */
internal class OtherInstances(val peers: KnownPeers, val ownKeys: OwnKeys?, val onNewMessage: () -> Unit)

/**
 * The actions of the users. `friends.proto` has the rules and the order of the errors.
 *
 * A call to [accounts] never runs inside a transaction. The transaction after it checks everything again.
 */
internal class Friends(
    private val database: ServiceDatabase,
    private val accounts: AccountDirectory,
    private val instance: Instance,
    private val others: OtherInstances,
    private val clock: Clock,
    private val inEqualTime: EqualTime = EqualTime(),
) {
    suspend fun get(accountId: String): FriendsView {
        val me = account(accountId)
        val inactive = accounts.inactiveIds()
        return database.query { view(me, inactive, clock.nowInMicros()) }
    }

    suspend fun sendRequest(accountId: String, to: FriendAddress, invite: InviteTicket?): FriendsView {
        val address = localForm(to)
        if (invite != null && !(isInviteCode(invite.code) && invite.keyId?.let(::isInviteCode) != false)) incompleteLink()
        // Without the key ID, a false certificate at the first contact could confirm the friendship.
        if (invite != null && invite.keyId == null && address.domain != null) incompleteLink()
        val me = account(accountId)
        if (address == me.address) invalid("This is your own address.", Refusal(RefusalReason.OWN_ADDRESS))
        if (address.domain != null) return sendToOtherInstance(me, address, invite)

        val first = database.query { nextStep(me, address, invite, clock.nowInMicros()) }
        if (first is NextStep.Nothing) return get(accountId)
        // Only now, after all checks of the sender: neither an error nor its time can tell anything about the recipient.
        return inEqualTime {
            val friend = accounts.byUserName(address.userName)
            change(me, address) { now ->
                when (val step = nextStep(me, address, invite, now)) {
                    NextStep.Nothing -> Unit
                    is NextStep.Accept -> acceptHere(me, step.request, friend ?: letterNotFound())
                    is NextStep.Send -> {
                        step.replaced?.let { FriendStore.save(it.end(now)) }
                        deliver(me, address, friend, invite, now)
                    }
                }
            }
        }
    }

    /** The answer never depends on the other instance, because this call doesn't contact it. */
    private suspend fun sendToOtherInstance(me: LocalAccount, address: FriendAddress, invite: InviteTicket?): FriendsView =
        change(me, address) { now ->
            val step = nextStep(me, address, invite, now)
            FriendStore.removeInvalidInvitesTo(me.id, address)
            when (step) {
                NextStep.Nothing -> Unit
                is NextStep.Accept -> acceptOther(me, step.records, step.request, now)
                is NextStep.Send -> {
                    val domain = domainOf(address)
                    PeerStore.addIfAbsent(others.peers.strangers.toPeer(domain, now))
                    // The user knows the address with the key of the old record. When the instance has a new one now, the user sees that.
                    val key = step.replaced?.key ?: PeerStore.get(domain)?.keys?.pin?.key
                    val request = newRequest(me, address, recipientId = null, key, now)
                    val records = FriendStore.records(me.id, address, now)
                    FriendStore.save(records, records.makePlaceForRequest(now) + request)
                    Outbox.add(OutboxKind.REQUEST, request, now, invite?.let { proofOf(it, request, me) })
                }
            }
        }

    private fun proofOf(invite: InviteTicket, request: Friendship, me: LocalAccount): InviteProof {
        val key = InviteCodes.key(request.friend, invite.code)
        return InviteProof(InviteCodes.proof(key, request.friendshipId, fullAddress(me.address), request.friend), checkNotNull(invite.keyId))
    }

    private sealed interface NextStep {
        data object Nothing : NextStep
        class Accept(val records: Records, val request: Friendship) : NextStep
        class Send(val replaced: Friendship?) : NextStep
    }

    /**
     * The user writes the address of the sender. A declined request of another instance has no letter, so the user can't see its key, and the
     * sender can have lost it. A new request works in each case: when the other one still exists, the two cross.
     */
    private fun canAcceptByAddress(record: Friendship): Boolean =
        record.isOpenRequest && (record.friend.domain == null || record.state == FriendshipState.RECEIVED)

    private fun isConfirmedBy(invite: InviteTicket?, letter: Friendship): Boolean {
        val keyId = invite?.keyId
        if (keyId == null || letter.key == null) return true
        return keysOf(letter.friend)?.confirms(letter.key, keyId) == true
    }

    /** Checks a new request with the data of the sender only. The order is the one in `friends.proto`. */
    private fun nextStep(me: LocalAccount, to: FriendAddress, invite: InviteTicket?, now: Instant): NextStep {
        val records = FriendStore.records(me.id, to, now)
        val own = records.main
        if (own?.state == FriendshipState.ACTIVE) {
            fail(ErrorKind.ALREADY_EXISTS, "You are friends with ${complete(to)} already.")
        }
        if (own?.state == FriendshipState.CONFIRMING) return NextStep.Nothing
        if (FriendStore.isBlocked(me.id, to)) {
            fail(ErrorKind.WRONG_STATE, "You block ${complete(to)}. Remove the block first.")
        }
        checkContact(me, to)
        // A link never accepts the letter of another instance with this address, for example with a false certificate.
        val open = records.all.find { canAcceptByAddress(it) && isConfirmedBy(invite, it) }
        if (open != null) {
            // The user must see the new key in the letter first.
            if (newLock(records, open, keysOf(to)) != null) lockChanged()
            checkFriendLimit(me, now)
            return NextStep.Accept(records, open)
        }
        if (own?.state == FriendshipState.SENT) {
            if (invite == null) return NextStep.Nothing
        } else {
            checkFriendLimit(me, now)
        }
        val today = FriendStore.countRequestsAfter(me.id, now - 24.hours)
        if (today >= FriendLimits.MAX_REQUESTS_PER_DAY) {
            fail(
                ErrorKind.LIMIT_REACHED,
                "You sent $today requests in the last 24 hours. Try again tomorrow.",
                Refusal(RefusalReason.REQUESTS_OF_THE_DAY, max = FriendLimits.MAX_REQUESTS_PER_DAY),
            )
        }
        return NextStep.Send(own)
    }

    /**
     * Stores the request, and gives it to the recipient on this instance. The statements are the same for each recipient, also for
     * none, until both users agree (P-046).
     */
    private fun deliver(me: LocalAccount, to: FriendAddress, found: LocalAccount?, invite: InviteTicket?, now: Instant) {
        val nobody = nobody(to.userName)
        // The account can be deleted after the lookup.
        val isDeleted = FriendStore.isDeleted(found?.id ?: nobody)
        val friend = found?.takeIf { !isDeleted }
        val friendId = friend?.id ?: nobody
        val request = newRequest(me, to, friend?.id, key = null, now)
        val inviteKey = invite?.let { InviteCodes.key(fullAddress(request.friend), it.code) }
        FriendStore.endExpired(friendId, now)
        val recipient = Recipient(
            accountId = friendId,
            records = FriendStore.records(friendId, me.address, now),
            // The user of an account that is off can't answer, so the request has no effect, also with an invite link.
            isBlocking = FriendStore.isBlocked(friendId, me.address) || friend?.isActive == false,
            isSeen = false,
            hasInvite = inviteKey != null && FriendStore.hasInvite(friendId, inviteKey, now),
            hasUnconfirmedLink = false,
            friends = FriendStore.countFriends(friendId, now),
            waiting = FriendStore.waitingDomains(friendId, now).size,
            waitingOfOwner = 0,
        )
        val received = recipient.receive(FriendRequest(request.friendshipId, me.address, me.displayName, me.id, key = null, now))
        val isActive = friend != null && received.agreed != null
        FriendStore.save(if (isActive) request.activate(request.friendshipId, friend.id, friend.displayName) else request)
        received.rows.forEach(FriendStore::save)
        if (isActive && received.usesInvite) {
            FriendStore.useInvite(checkNotNull(inviteKey), now)
            FriendStore.addInviteUsedLetter(friendId, me.address, me.displayName, now)
        }
    }

    suspend fun cancelRequest(accountId: String, requestId: String): FriendsView {
        val me = account(accountId)
        val id = parseId(requestId)
        // A request with an invalid invite never went to the other instance, so nobody gets a message.
        if (id != null && database.write { FriendStore.removeInvalidInvite(me.id, id) }) return get(accountId)
        return inEqualTime {
            changeRecord(accountId, requestId, "This request doesn't exist.") { _, records, now ->
                val record = checkNotNull(records.main)
                val isFriend = record.state == FriendshipState.ACTIVE || record.state == FriendshipState.CONFIRMING
                if (isFriend && record.isOwnRequest) {
                    fail(ErrorKind.ALREADY_EXISTS, "${complete(record.friend)} accepted your request.")
                }
                if (record.state != FriendshipState.SENT) notFound("This request doesn't exist.")
                endBoth(me, records, now)
            }
        }
    }

    suspend fun removeFriend(accountId: String, friendId: String): FriendsView =
        changeRecord(accountId, friendId, "This friend doesn't exist.") { me, records, now ->
            if (!checkNotNull(records.main).isFriend) notFound("This friend doesn't exist.")
            endBoth(me, records, now)
        }

    suspend fun acceptLetter(accountId: String, letterId: String, confirmedKeyId: String?): FriendsView {
        val me = account(accountId)
        val id = parseId(letterId) ?: letterNotFound()
        val first = database.query { letterRequest(me, id, confirmedKeyId, clock.nowInMicros()).second }
        if (first.friend.domain != null) {
            return change(me, first.friend) { now ->
                val (records, request) = letterRequest(me, id, confirmedKeyId, now)
                checkContact(me, request.friend)
                // A friend who asks again has a place already.
                if (records.main?.isFriend != true && records.main?.state != FriendshipState.SENT) checkFriendLimit(me, now)
                FriendStore.removeInvalidInvitesTo(me.id, request.friend)
                acceptOther(me, records, request, now)
            }
        }
        val friend = first.friendAccountId?.let { accounts.byId(it) } ?: letterNotFound()
        return change(me, FriendAddress(friend.userName, domain = null)) { now ->
            val request = letterRequest(me, id, confirmedKeyId, now).second
            checkFriendLimit(me, now)
            acceptHere(me, request, friend)
        }
    }

    private fun letterRequest(me: LocalAccount, id: Uuid, confirmedKeyId: String?, now: Instant): Pair<Records, Friendship> {
        val record = FriendStore.liveById(me.id, id, now)
        val records = record?.let { FriendStore.records(me.id, it.friend, now) }
        val request = listOfNotNull(records?.main, records?.waiting).find { it.id == id && it.state == FriendshipState.RECEIVED }
        if (records == null || request == null) {
            if (FriendStore.hasLetter(me.id, id)) fail(ErrorKind.WRONG_STATE, "This letter isn't a request.", RefusalReason.LETTER_IS_NO_REQUEST)
            letterNotFound()
        }
        if (newLock(records, request, keysOf(request.friend))?.offered != confirmedKeyId) lockChanged()
        return records to request
    }

    suspend fun declineLetter(accountId: String, letterId: String): FriendsView {
        val me = account(accountId)
        val id = parseId(letterId) ?: letterNotFound()
        val address = database.query { FriendStore.liveById(me.id, id, clock.nowInMicros()) }?.friend
        return change(me, address?.takeIf { it.domain != null }) { now ->
            val record = FriendStore.liveById(me.id, id, now)?.takeIf { it.state == FriendshipState.RECEIVED }
            if (record != null) FriendStore.save(record.decline())
            else if (!FriendStore.removeLetter(me.id, id)) letterNotFound()
        }
    }

    suspend fun confirmNewLock(accountId: String, id: String, confirmedKeyId: String): FriendsView =
        changeRecord(accountId, id, "This friend doesn't exist.") { _, records, now ->
            val record = checkNotNull(records.main)
            if (!record.isFriend && record.state != FriendshipState.SENT) notFound("This friend doesn't exist.")
            if (record.key != null && record.key.id == confirmedKeyId) return@changeRecord
            val keys = keysOf(record.friend)
            if (keys == null || newLock(records, record, keys)?.offered != confirmedKeyId) lockChanged()
            FriendStore.save(record.copy(key = keys.current))
            Outbox.retryNow(record.id, now)
        }

    suspend fun createInvite(accountId: String): NewInvite {
        val me = account(accountId)
        val code = InviteCodes.create()
        return database.write {
            lockAccounts(setOf(me.userName))
            requireNotDeleted(me)
            val now = clock.nowInMicros()
            if (FriendStore.invites(me.id, now).count { !it.isUsed } >= FriendLimits.MAX_OPEN_INVITES) {
                fail(ErrorKind.LIMIT_REACHED, "You have ${FriendLimits.MAX_OPEN_INVITES} open invite links.", Refusal(RefusalReason.INVITES_FULL, max = FriendLimits.MAX_OPEN_INVITES))
            }
            val invite = Invite(Uuid.random(), now, now + FriendLimits.INVITE_LIFETIME, InviteCodes.hint(code), isUsed = false)
            FriendStore.addInvite(me.id, invite, InviteCodes.key(fullAddress(me.address), code))
            NewInvite(invite.id, me.userName, code, others.ownKeys?.current?.publicKey?.id, invite.expiresAt)
        }
    }

    /**
     * The lock of the account orders this call and the use of the link. A request that this instance handles later finds no invite, also when
     * it arrived before this call.
     */
    suspend fun revokeInvite(accountId: String, inviteId: String): FriendsView {
        val me = account(accountId)
        return change(me, friend = null) { now ->
            val id = parseId(inviteId)
            if (id != null && FriendStore.revokeInvite(me.id, id, now)) return@change
            if (FriendStore.invites(me.id, now).any { it.id == id }) {
                fail(ErrorKind.WRONG_STATE, "Somebody used this invite link already, so you can't revoke it.")
            }
            notFound("This invite link doesn't exist.")
        }
    }

    suspend fun blockAddress(accountId: String, target: FriendAddress): FriendsView {
        val address = localForm(target)
        val me = account(accountId)
        if (address == me.address) invalid("This is your own address.", Refusal(RefusalReason.OWN_ADDRESS))
        // The block also cancels a sent request, so it has the time of [cancelRequest].
        return inEqualTime {
            change(me, address) { now ->
                if (!addBlock(me, BlockTarget(address.userName, address.domain))) return@change
                FriendStore.removeLettersFrom(me.id) { it == address }
                FriendStore.removeInvalidInvitesTo(me.id, address)
                endForBlock(me, FriendStore.records(me.id, address, now), now)
            }
        }
    }

    suspend fun blockDomain(accountId: String, target: String): FriendsView {
        val domain = validateInstanceDomain(target).orInvalid()
        if (domain == instance.domain) invalid("This is the domain of your own instance.", Refusal(RefusalReason.OWN_DOMAIN))
        val me = account(accountId)
        val pattern = DomainPattern(domain, withSubdomains = true)
        fun matching(now: Instant) =
            FriendStore.allLive(me.id, now).filter { it.main?.friend?.domain?.let(pattern::matches) == true }

        // Under the lock of the account, no record of another domain appears. The first lookup finds the domains to lock.
        val domains = database.query { matching(clock.nowInMicros()) }.mapNotNull { it.main?.friend?.domain }.toSet()
        return change(me, friend = null, domains) { now ->
            if (!addBlock(me, BlockTarget(userName = null, domain))) return@change
            FriendStore.removeLettersFrom(me.id) { it.domain?.let(pattern::matches) == true }
            FriendStore.removeInvalidInvitesTo(me.id, pattern)
            val records = matching(now)
            shareDomains(records.mapNotNull { it.main?.friend?.domain }.toSet() - domains)
            records.forEach { endForBlock(me, it, now) }
        }
    }

    /** Returns false when the account has the block already. */
    private fun addBlock(me: LocalAccount, target: BlockTarget): Boolean {
        val blocks = FriendStore.blocks(me.id)
        if (blocks.any { it.target == target }) return false
        if (blocks.size >= FriendLimits.MAX_BLOCKS) {
            fail(ErrorKind.LIMIT_REACHED, "You have ${FriendLimits.MAX_BLOCKS} blocks.", Refusal(RefusalReason.BLOCKS_FULL, max = FriendLimits.MAX_BLOCKS))
        }
        FriendStore.addBlock(me.id, target)
        return true
    }

    private fun endForBlock(me: LocalAccount, records: Records, now: Instant) {
        val main = records.main ?: return
        // First, so it doesn't take the place of the main record.
        records.waiting?.let { FriendStore.save(it.end(now)) }
        // The sender of a waiting request must not learn about the block.
        if (main.needsEndMessage) endBoth(me, Records(main), now) else FriendStore.save(main.end(now))
    }

    suspend fun removeBlock(accountId: String, blockId: String): FriendsView {
        val me = account(accountId)
        return change(me, friend = null) {
            val id = parseId(blockId)
            if (id == null || !FriendStore.removeBlock(me.id, id)) notFound("This block doesn't exist.")
        }
    }

    /**
     * Ends all friendships and requests of an account that `library` deleted, and deletes the rest of its data. Each other user learns the same
     * as from [removeFriend] and [cancelRequest].
     *
     * Each part is its own transaction, and a second call completes the work of a stopped one.
     */
    suspend fun deleteAccount(id: Uuid, userName: String) {
        val me = LocalAccount(id, userName, displayName = "", isActive = false)
        database.write {
            lockAccounts(setOf(userName))
            FriendStore.setDeleted(id, clock.nowInMicros())
        }
        // No call adds a record from now on.
        val addresses = database.query { FriendStore.allLive(id, clock.nowInMicros()) }.mapNotNull { it.main?.friend }
        for (address in addresses) {
            database.write {
                lockAccounts(setOfNotNull(userName, address.userName.takeIf { address.domain == null }))
                shareDomains(setOfNotNull(address.domain))
                val now = clock.nowInMicros()
                endForBlock(me, FriendStore.records(id, address, now), now)
            }
        }
        withContext(NonCancellable) {
            val domains = database.write {
                lockAccounts(setOf(userName))
                FriendStore.domainsOf(id).also { FriendStore.deleteAccount(id, userName, clock.nowInMicros()) }
            }
            for (domain in domains) FederationDomain.parse(domain)?.let { others.peers.recordsChanged(it) }
            others.peers.cleanUp()
            others.onNewMessage()
        }
    }

    // Visits.

    /** Returns `null` when the account has no active friendship with this ID, and for a friend on another instance. */
    suspend fun visitedFriend(accountId: String, friendId: String): VisitedFriend? {
        val account = parseId(accountId) ?: return null
        val id = parseId(friendId) ?: return null
        val record = database.query { FriendStore.liveById(account, id, clock.nowInMicros()) }
        if (record?.state != FriendshipState.ACTIVE) return null
        return VisitedFriend(record.id, record.friendAccountId ?: return null, record.friend.userName, checkNotNull(record.displayName))
    }

    /** Writes only a new name. So a visit leaves no trace in the database (P-049). */
    suspend fun updateDisplayName(recordId: Uuid, stored: String, name: String) {
        if (name != stored) database.write { FriendStore.updateDisplayName(recordId, name) }
    }

    /** Each batch is one transaction. */
    suspend fun cleanUp() {
        val now = clock.nowInMicros()
        do {
            val hasMore = database.write { FriendStore.cleanUp(now) }
        } while (hasMore)
        others.peers.cleanUp()
    }

    // Parts of the actions.

    /**
     * Runs [action] with the locks of the account and of [friend], or of [domains]. The end of an expired record is stored first,
     * so that a new record has its place.
     */
    private suspend fun change(
        me: LocalAccount,
        friend: FriendAddress?,
        domains: Set<String> = setOfNotNull(friend?.domain),
        action: JdbcTransaction.(now: Instant) -> Unit,
    ): FriendsView = withContext(NonCancellable) {
        val inactive = accounts.inactiveIds()
        // A canceled call must not skip the change of the copy in memory.
        val view = database.write {
            lockAccounts(setOfNotNull(me.userName, friend?.userName?.takeIf { friend.domain == null }))
            shareDomains(domains)
            requireNotDeleted(me)
            // After the lock: the time never goes back between two changes of one record.
            val now = clock.nowInMicros()
            FriendStore.endExpired(me.id, now)
            action(now)
            view(me, inactive, now)
        }
        for (domain in domains) others.peers.recordsChanged(checkNotNull(FederationDomain.parse(domain)))
        if (domains.isNotEmpty()) others.onNewMessage()
        view
    }

    private suspend fun changeRecord(
        accountId: String,
        recordId: String,
        notFound: String,
        action: (me: LocalAccount, records: Records, now: Instant) -> Unit,
    ): FriendsView {
        val me = account(accountId)
        val id = parseId(recordId) ?: notFound(notFound)
        // The address of a record never changes. The transaction needs it for the lock.
        val address = database.query { FriendStore.liveById(me.id, id, clock.nowInMicros()) }?.friend ?: notFound(notFound)
        return change(me, address) { now ->
            val records = FriendStore.records(me.id, address, now)
            if (records.main?.id != id) notFound(notFound)
            action(me, records, now)
        }
    }

    /** Both users are on this instance. */
    private fun acceptHere(me: LocalAccount, request: Friendship, friend: LocalAccount) {
        val theirs = checkNotNull(FriendStore.byFriendshipId(friend.id, me.address, request.friendshipId)) { "The sender has no request" }
        check(theirs.state == FriendshipState.SENT) { "The request of the sender is ${theirs.state}" }
        FriendStore.save(request.activate(request.friendshipId, friend.id, friend.displayName))
        FriendStore.save(theirs.activate(request.friendshipId, me.id, me.displayName))
    }

    /** The user saw the current key of the other instance, or it is the key of the request. */
    private fun acceptOther(me: LocalAccount, records: Records, request: Friendship, now: Instant) {
        check(request.accountId == me.id)
        val rows = records.accept(request, keysOf(request.friend)?.current ?: request.key, now)
        FriendStore.save(records, rows)
        Outbox.add(OutboxKind.CONFIRM, rows.last(), now)
    }

    /** Ends the own record, and the other user gets the message. The work is the same for each recipient of a request (P-046). */
    private fun endBoth(me: LocalAccount, records: Records, now: Instant) {
        val record = checkNotNull(records.main)
        if (record.friend.domain != null) {
            FriendStore.save(records, records.endMain(now))
            Outbox.add(OutboxKind.END, record, now)
            return
        }
        val other = FriendStore.byFriendshipId(record.friendAccountId ?: nobody(record.friend.userName), me.address, record.friendshipId)
        FriendStore.save(record.end(now))
        other?.let { FriendStore.save(it.receiveEnd(now)) }
        // Both users agreed, so the additional work tells nobody anything.
        if (record.isFriend) listOfNotNull(record, other).forEach { FriendStore.removeInviteUsedLetters(it.accountId, it.friend) }
    }

    /** @param inactive the accounts that are off */
    private fun view(me: LocalAccount, inactive: Set<Uuid>, now: Instant): FriendsView {
        val entries = FriendStore.allLive(me.id, now)
        val peers = PeerStore.keysOf(entries.mapNotNull { it.main?.friend?.domain }.toSet())
        val isAllowed = instance.contactRules(me.id)
        val sequences = FriendStore.sequences(me.id)
        fun lock(records: Records, record: Friendship) = newLock(records, record, record.friend.domain?.let(peers::get))
        fun <T> select(isSelected: (Friendship) -> Boolean, map: (Records, Friendship) -> T): List<T> = entries
            .flatMap { records -> listOfNotNull(records.main, records.waiting).filter(isSelected).map { records to it } }
            .sortedBy { sequences.getValue(it.second.id) }
            .map { (records, record) -> map(records, record) }

        val requests = select({ it.state == FriendshipState.RECEIVED }) { records, request ->
            val isFriend = request.isWaiting && records.main?.state == FriendshipState.ACTIVE
            sequences.getValue(request.id) to Letter(
                id = request.id,
                kind = if (isFriend) LetterKind.ASKS_AGAIN else LetterKind.FRIEND_REQUEST,
                from = request.friend,
                displayName = checkNotNull(request.displayName),
                receivedAt = request.startedAt,
                newLock = lock(records, request),
            )
        }
        val sentRequests = select({ it.state == FriendshipState.SENT }) { records, record ->
            sequences.getValue(record.id) to SentRequest(record, lock(records, record))
        }
        val invalidInvites = FriendStore.invalidInvites(me.id, now).map { (sequence, record) -> sequence to SentRequest(record, newLock = null) }
        return FriendsView(
            ownUserName = me.userName,
            otherInstancesAllowed = instance.allowsOtherInstances(me.id),
            friends = select({ it.isFriend }) { records, record ->
                val lock = lock(records, record)
                Friend(record, conditionOf(record, lock, record.friend.domain?.let(isAllowed) ?: (record.friendAccountId !in inactive)), lock)
            },
            sentRequests = (sentRequests + invalidInvites).sortedBy { it.first }.map { it.second },
            letters = (requests + FriendStore.usedInvites(me.id)).sortedBy { it.first }.map { it.second },
            blocks = FriendStore.blocks(me.id),
            invites = FriendStore.invites(me.id, now),
        )
    }

    private fun conditionOf(record: Friendship, lock: NewLock?, isAllowed: Boolean): FriendCondition = when {
        lock != null -> FriendCondition.NEW_LOCK
        !isAllowed || record.mark == VisitMark.PAUSED -> FriendCondition.PAUSED
        record.state == FriendshipState.CONFIRMING -> FriendCondition.WAITING
        record.mark == VisitMark.NOT_AVAILABLE -> FriendCondition.NOT_AVAILABLE
        else -> FriendCondition.OPEN
    }

    private fun checkFriendLimit(me: LocalAccount, now: Instant) {
        if (FriendStore.countFriends(me.id, now) >= FriendLimits.MAX_FRIENDS) {
            fail(ErrorKind.LIMIT_REACHED, "You have ${FriendLimits.MAX_FRIENDS} friends and sent requests.", Refusal(RefusalReason.FRIENDS_FULL, max = FriendLimits.MAX_FRIENDS))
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
        val domain = address.domain?.let { validateInstanceDomain(it).orInvalid() }?.takeIf { it != instance.domain }
        if (domain != null && FederationDomain.parse(domain) == null) invalid("This domain can't have an instance.")
        return FriendAddress(name, domain)
    }

    private fun domainOf(address: FriendAddress) = checkNotNull(address.domain?.let(FederationDomain::parse))

    private fun keysOf(address: FriendAddress): PeerKeys? = address.domain?.let { PeerStore.get(it)?.keys }

    private fun fullAddress(address: FriendAddress) = address.copy(domain = address.domain ?: instance.domain)

    private fun complete(address: FriendAddress): String = fullAddress(address).toString()

    private suspend fun account(accountId: String): LocalAccount =
        parseId(accountId)?.let { accounts.byId(it) }?.takeIf { it.isActive } ?: noAccount()

    /** The account can be deleted after the lookup. Call it with the lock of the account. */
    private fun requireNotDeleted(me: LocalAccount) {
        if (FriendStore.isDeleted(me.id)) noAccount()
    }

    private fun noAccount(): Nothing = notFound("This account doesn't exist.")

    private fun incompleteLink(): Nothing = invalid("The invite link isn't complete. Copy it again.")

    private fun letterNotFound(): Nothing = notFound("This letter doesn't exist.")

    private fun lockChanged(): Nothing =
        fail(ErrorKind.LOCK_CHANGED, "The lock changed again. Compare the new key before you continue.")
}

/**
 * The question about a new key, or `null` when the user has nothing to confirm.
 *
 * @param record a record of [records]
 */
internal fun newLock(records: Records, record: Friendship, keys: PeerKeys?): NewLock? {
    val current = keys?.current ?: return null
    val known = when {
        record.isWaiting && records.main?.isPausedByKey(current) == true -> records.main.key
        record.isPausedByKey(current) -> record.key
        // The user never saw this address with the key that the request has.
        record.isOpenRequest && keys.pin.key != current -> keys.pin.key
        else -> null
    }
    return known?.let { NewLock(it.id, current.id) }
}
