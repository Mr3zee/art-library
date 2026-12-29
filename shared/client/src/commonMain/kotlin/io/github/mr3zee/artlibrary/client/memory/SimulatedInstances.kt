package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.domain.InviteLink
import io.github.mr3zee.artlibrary.domain.Validation
import kotlin.time.Duration
import kotlin.time.Instant

/**
 * The other instances of an [InMemoryGateway], for the UI and for tests. The functions are the actions of the users and
 * the administrators there. The gateway needs a domain.
 *
 * An instance exists for each domain, and it is online. A user exists after [addUser] only.
 */
class SimulatedInstances internal constructor(private val state: MemoryState, private val friends: MemoryFriends) {
    private class Instance {
        var keyNumber = 1
        var keyChangedAt = Instant.DISTANT_PAST
        var isOnline = true
        var isPaused = false
        var isCompatible = true
        var isLockChecked = false
        var changesLeft = 0
    }

    private class User(val displayName: String, var rooms: RoomsForFriends) {
        var isTooLarge = false

        /** The user names of this gateway that the user is a friend of, on the side of the other instance. */
        val friends = mutableSetOf<String>()
        val inviteCodes = mutableSetOf<String>()
    }

    /** The result of a read of a library. */
    internal sealed interface Answer {
        class Rooms(val rooms: RoomsForFriends) : Answer
        data object NotFriends : Answer
        data object Paused : Answer
        data object Offline : Answer
        data object Incompatible : Answer
        data object LockCheck : Answer
        data object TooLarge : Answer
    }

    private val instances = mutableMapOf<String, Instance>()
    private val users = mutableMapOf<FriendAddress, User>()

    private fun instance(domain: String) = instances.getOrPut(domain) { Instance() }

    private fun user(address: String): Pair<FriendAddress, User> {
        val key = parse(address)
        return key to checkNotNull(users[key]) { "Add the user $address first." }
    }

    private fun parse(address: String): FriendAddress {
        val result = (FriendAddress.parse(address) as? Validation.Valid)?.value
        require(result?.domain != null && result.domain != friends.ownDomain) { "$address isn't on another instance." }
        return result
    }

    /**
     * Adds a user, or changes the library of a user.
     *
     * @param rooms the rooms that friends see, in their order. No room: the user closed them all, or never confirmed the card "What friends see".
     */
    fun addUser(address: String, displayName: String, vararg rooms: VisitedLibrary = arrayOf(sampleRoom(displayName))) {
        val key = parse(address)
        val shown = RoomsForFriends(users[key]?.displayName ?: displayName, rooms.asList())
        users[key]?.let { it.rooms = shown } ?: users.put(key, User(displayName, shown))
    }

    /** The user accepts the request of [userName]. Nothing happens without a request. */
    fun acceptRequest(address: String, userName: String) {
        friends.update()
        val (key, user) = user(address)
        val record = record(userName, key)?.takeIf { it.state == FriendshipState.SENT } ?: return
        user.friends += userName
        record.displayName = user.displayName
        record.state = FriendshipState.CONFIRMING
        friends.update()
    }

    /** The user sends a request to [userName]. With [inviteLink], the user uses a link of [userName]. */
    fun sendRequest(address: String, userName: String, inviteLink: String? = null) {
        friends.update()
        val (key, user) = user(address)
        // The other instance has its side of the friendship as soon as this side agrees.
        user.friends += userName
        val code = inviteLink?.let { (InviteLink.parse(it, friends.ownDomain) as? Validation.Valid)?.value?.code }
        friends.receive(key, user.displayName, userName, code)
    }

    /** The user cancels a request to [userName] or ends the friendship. */
    fun end(address: String, userName: String) {
        val (key, user) = user(address)
        user.friends -= userName
        friends.endFromPeer(state.accounts.getValue(userName).account.id, key)
    }

    /** The other instance loses its record. The next visit makes the friend "not available". */
    fun forget(address: String, userName: String) {
        user(address).second.friends -= userName
    }

    /** Returns an invite link of the user. */
    fun createInvite(address: String): String {
        val (key, user) = user(address)
        val code = newCode().also { user.inviteCodes += it }
        return InviteLink(key, code, keyId(checkNotNull(key.domain))).toText(publicUrl = "")
    }

    fun setOnline(domain: String, isOnline: Boolean) {
        instance(domain).isOnline = isOnline
    }

    /** The administrator there pauses the contact, or continues it. */
    fun setPaused(domain: String, isPaused: Boolean) {
        instance(domain).isPaused = isPaused
    }

    /** False: the other instance has no common version of the contract. */
    fun setCompatible(domain: String, isCompatible: Boolean) {
        instance(domain).isCompatible = isCompatible
    }

    /** True: this instance checks a new key of the other one, which takes 6 hours. No visit works in this time, and the friend stays open. */
    fun setLockChecked(domain: String, isChecked: Boolean) {
        instance(domain).isLockChecked = isChecked
    }

    /**
     * The users there change their libraries during the next visits: the next [times] requests for a later page find a change. A library
     * with one page has no later page.
     */
    fun changeDuringVisits(domain: String, times: Int = Int.MAX_VALUE) {
        instance(domain).changesLeft = times
    }

    /** True: the library of the user is above the limits of a visit. */
    fun setTooLarge(address: String, isTooLarge: Boolean) {
        user(address).second.isTooLarge = isTooLarge
    }

    /** The key changes without proof. @param age the time since the change */
    fun changeLock(domain: String, age: Duration = Duration.ZERO) {
        instance(domain).run {
            keyNumber++
            keyChangedAt = state.clock.now() - age
        }
    }

    /** The first key returns. */
    fun restoreLock(domain: String) {
        instance(domain).run {
            keyNumber = 1
            keyChangedAt = state.clock.now()
        }
    }

    internal fun keyId(domain: String): String = keyIdOf(domain, instance(domain).keyNumber)

    internal fun keyChangedAt(domain: String): Instant = instance(domain).keyChangedAt

    internal fun isOnline(domain: String): Boolean = instance(domain).isOnline

    /** A request of this gateway arrives. Only a valid invite has an effect. Otherwise the user there decides later. */
    internal fun receive(record: FriendRecord, invite: InviteTicket?) {
        val domain = checkNotNull(record.address.domain)
        if (invite?.keyId == null) return
        record.inviteKeyId = invite.keyId
        friends.checkInvite(record)
        if (invite.keyId != keyId(domain) || !isOnline(domain) || users[record.address]?.inviteCodes?.remove(invite.code) != true) return
        acceptRequest(record.address.toString(), friends.account(record.accountId).account.userName)
    }

    internal fun read(record: FriendRecord): Answer {
        val instance = instance(checkNotNull(record.address.domain))
        val user = users[record.address]
        return when {
            instance.isLockChecked -> Answer.LockCheck
            !instance.isOnline -> Answer.Offline
            !instance.isCompatible -> Answer.Incompatible
            user == null || friends.account(record.accountId).account.userName !in user.friends -> Answer.NotFriends
            instance.isPaused -> Answer.Paused
            user.isTooLarge -> Answer.TooLarge
            else -> Answer.Rooms(user.rooms)
        }
    }

    /** Returns true when the library changes before this later page. */
    internal fun changesNow(domain: String): Boolean {
        val instance = instance(domain)
        if (instance.changesLeft == 0) return false
        if (instance.changesLeft != Int.MAX_VALUE) instance.changesLeft--
        return true
    }

    private fun record(userName: String, address: FriendAddress): FriendRecord? =
        state.accounts[userName]?.let { friends.record(it.account.id, address) }
}
