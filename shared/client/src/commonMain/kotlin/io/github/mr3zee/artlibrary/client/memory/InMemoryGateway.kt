package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.SelfTestOutcome
import io.github.mr3zee.artlibrary.api.friends.InviteState
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.library.Delivery
import io.github.mr3zee.artlibrary.api.library.DeliveryLine
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.DeliverySource
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.admin.AccountAdminApi
import io.github.mr3zee.artlibrary.client.auth.AuthApi
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.export.ExportApi
import io.github.mr3zee.artlibrary.client.federation.FederationAdminApi
import io.github.mr3zee.artlibrary.client.friends.FriendsApi
import io.github.mr3zee.artlibrary.client.friends.SharingApi
import io.github.mr3zee.artlibrary.client.friends.VisitApi
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.library.WingsApi
import io.github.mr3zee.artlibrary.client.records.RecordsApi
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.days
import kotlin.time.Clock
import kotlin.time.Duration
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * A gateway without a server, for the development of the UI and for tests. It has the rules, the limits,
 * and the error codes of the HTTP API. The data is lost when the object is lost.
 *
 * Differences from the server:
 * - One object is one browser: it has one session.
 * - The IDs aren't UUIDs. The seed always has the same IDs.
 * - An uploaded cover has one generated color, and a WebP image always has the size 400 x 600. The gateway checks only the
 *   first bytes of the image, and not the number of pixels.
 * - The number of attempts to sign in has no limit.
 *
 * @param seed the data at the start
 * @param signedIn signs in the account of [MemorySeed.DEMO]. [MemorySeed.EMPTY] ignores it.
 * @param domain the domain of the instance, or `null` when only friends on this instance are possible
 * @param delay the duration of each call
 * @param batchDelay the time that a batch of ISBNs needs for each book that isn't stored yet
 * @param generatedBooks more than 0 gives the account of [MemorySeed.DEMO] this number of generated books on
 * its shelves in place of the 40 books, and more books on the cart. The lookup then finds [GENERATED_SOURCE_BOOKS] more
 * books. The wing of the films, when it is open, gets the same number of films. For tests of the visuals.
 * @param cratedBooks the number of books in the crate of the account of [MemorySeed.DEMO]. Not more books go in than fit, so a large number fills
 * the crate. The crate of the films gets the same number.
 * @param demoFriends the friends of the account of [MemorySeed.DEMO]. They need a [domain].
 * @param friendCount the number of more friends with a small library, at most 500 with all others
 * @param readerCount the number of accounts of the instance, for a long ledger of the administrator. Some are off, some have an open password link, and some
 * have no contact with other instances. Without [MemorySeed.DEMO], it has no effect.
 * @param selfTestOutcome the outcome of each check of the self-test, or `null` for a usual instance: one warning, and one check that isn't possible
 * @param openWings the wings that the instance has. The account of [MemorySeed.DEMO] opened them all. The records exist also for the other ones.
 */
class InMemoryGateway(
    seed: MemorySeed = MemorySeed.DEMO,
    signedIn: Boolean = true,
    registrationMode: RegistrationMode = RegistrationMode.OPEN,
    domain: String? = null,
    delay: Duration = Duration.ZERO,
    clock: Clock = Clock.System,
    batchDelay: Duration = Duration.ZERO,
    generatedBooks: Int = 0,
    demoFriends: DemoFriends = DemoFriends.NONE,
    friendCount: Int = 0,
    cratedBooks: Int = 0,
    val openWings: Set<Wing> = setOf(Wing.BOOKS),
    readerCount: Int = 0,
    selfTestOutcome: SelfTestOutcome? = null,
) : GatewayApi {
    internal val state = MemoryState(registrationMode, clock)
    internal val memoryFriends = MemoryFriends(state, domain)
    private val calls = MemoryCalls(delay)

    override val auth: AuthApi = MemoryAuthApi(state, calls)
    override val wings: WingsApi = MemoryWingsApi(state, calls, openWings)
    override val books: BooksApi = MemoryBooksApi(state, calls, batchDelay)
    override val records: RecordsApi = MemoryRecordsApi(state, calls, openWings)
    override val friends: FriendsApi = MemoryFriendsApi(state, memoryFriends, calls) { isFriendsFailing }
    override val visits: VisitApi = MemoryVisitApi(state, memoryFriends, calls, openWings)
    override val sharing: SharingApi = MemorySharingApi(state, memoryFriends, calls)
    override val export: ExportApi = MemoryExportApi(state, calls, sharing, ::library)
    override val federation: FederationAdminApi = MemoryFederationAdminApi(state, memoryFriends, calls, selfTestOutcome) { isContactFailing }
    private val memoryAccounts = MemoryAccountAdminApi(state, memoryFriends, calls) { isReadersFailing }
    override val accounts: AccountAdminApi = memoryAccounts

    override fun library(wing: Wing): LibraryApi = MemoryLibraryApi(state, calls, wing) { wing in failingRooms }

    /** What happens on the other instances. */
    val otherInstances: SimulatedInstances get() = memoryFriends.instances

    /** The next change of the library, of a film, a series, or a game by hand, or of what friends see, the next opening of a room, or the next sign-out of this session fails with the HTTP status 503 and changes nothing. For tests of the UI. */
    fun failNextChange() {
        state.session().failsNextChange = true
    }

    /** The next sign-in or registration fails with this answer. A `null` [status] is a server that doesn't answer. For tests of the UI. */
    fun failNextEntry(status: Int?, code: ApiErrorCode? = null) {
        state.nextEntryFailure = GatewayException("The server refused.", status, code?.let { ApiError(it, "The server refused.") })
    }

    /** The session ends without a sign-out, as after 30 days without a use. The next call finds it. For tests of the UI. */
    fun endSession() {
        state.signedIn = null
    }

    /** The next lookup, search, or start of a batch fails, because the book sources don't answer. For tests of the UI. */
    fun failNextLookup() {
        state.failsNextLookup = true
    }

    /** The administrator ends the contact with other instances. Friends on this instance stay. For tests of the UI. */
    fun turnContactOff() {
        memoryFriends.mode = FederationMode.OFF
    }

    /**
     * Hides these items of each room from friends: the second item of the first shelf, the last one of the cart, and the first one of each kind that these
     * two don't have. Then it hides the next items of the library until the room has [count] hidden ones. For tests of the UI.
     */
    fun hideSomeItems(count: Int = 0) {
        for (room in state.session().wings) {
            val items = room.library.items
            val ids = setOf(room.library.shelves.first().itemIds.getOrNull(1), room.library.cart.lastOrNull())
            val first = items.filter { it.id in ids }
            val others = items.filter { it.kind !in first.map { each -> each.kind } }.distinctBy { it.kind }
            val hidden = (first + others + items).distinct().take(maxOf(count, first.size + others.size))
            room.apply(MemoryChange(items = hidden.map { it.copy(hidden = true) }))
        }
    }

    /**
     * A list of books that the catalog found already, so the delivery card stands in the room of the books. For the demo and for tests of the UI.
     *
     * @param books the lines with a book
     * @param linesWithoutBook lines that the catalog didn't find, after the books
     */
    fun addDelivery(books: Int, linesWithoutBook: Int = 0) {
        val session = state.session().wing(Wing.BOOKS)
        val editions = waitingEditions(books)
        editions.forEach { state.editions[it.id] = StoredEdition(it) }
        val found = editions.map { DeliveryLine(state.nextId("line"), it.isbn13.orEmpty(), DeliveryLineState.FOUND, ItemKind.BOOK, it.id) }
        val others = List(linesWithoutBook) { DeliveryLine(state.nextId("line"), generatedIsbn(UNKNOWN_ISBNS + it), DeliveryLineState.NOT_FOUND) }
        val delivery = Delivery(state.nextId("delivery"), DeliverySource.LIST, ready = true, state.clock.now(), found + others)
        session.apply(MemoryChange(deliveries = session.library.deliveries + delivery, editions = editions))
    }

    /** The libraries of these rooms fail to load with the HTTP status 503. For tests of the UI. */
    val failingRooms: MutableSet<Wing> = mutableSetOf()

    /** In each group of 50 items of a shelf, 5 lie in a stack and one shows its front, in all rooms of all users of this instance. For tests of the UI. */
    fun turnSomeItems() {
        for (session in state.accounts.values.flatMap { it.wings }) {
            val items = session.library.items.associateBy { it.id }
            val turned = session.library.shelves.flatMap { shelf ->
                shelf.itemIds.chunked(GROUP_OF_POSITIONS).flatMap { group ->
                    val stackId = state.nextId("stack")
                    group.drop(2).take(STACK_OF_GROUP).map { items.getValue(it).copy(stackId = stackId) } +
                        group.take(1).map { items.getValue(it).copy(faceOut = true) }
                }
            }
            session.apply(MemoryChange(items = turned))
        }
    }

    /** The calls of [friends] fail with the HTTP status 503. For tests of the UI. */
    var isFriendsFailing: Boolean = false

    /** The list of all readers for the administrator fails with the HTTP status 503. For tests of the UI. */
    var isReadersFailing: Boolean = false

    /** The contact service doesn't answer the administrator: the calls of [federation] fail with the HTTP status 503. For tests of the UI. */
    var isContactFailing: Boolean = false

    /** Open invites of this session. Each one ends an hour after the one before. For the demo and for tests of the UI. */
    fun addInvites(count: Int) {
        val session = state.session()
        repeat(count) {
            val number = state.nextNumber()
            state.invites["INVITE$number"] = StoredInvite("invite-$number", session, state.clock.now() + 6.days + it.hours)
        }
    }

    /** The reader of this session, or the one of the demo before the sign-in, opened only [opened]. The instance keeps its other wings, so the reader can open them. For the demo and for tests of the UI. */
    fun keepOpened(opened: Set<Wing>) {
        val account = state.signedIn ?: state.accounts.getValue(DEMO_USER_NAME)
        account.wings.map { it.wing }.filter { it !in opened }.forEach(account::leaveOut)
    }

    /** Somebody uses each open invite. This session doesn't know it yet. For tests of the UI. */
    fun useInvitesElsewhere() = state.invites.clear()

    /** The secret part of a new password link for [userName]. Without such an account, the link has no effect. For the demo and for tests of the UI. */
    fun makePasswordLink(userName: String): String {
        val code = "demo-link".padEnd(43, '-')
        state.accounts[userName]?.passwordLink = code to state.clock.now() + 1.hours
        return "#code=$code"
    }

    /** Another administrator changes an account, or deletes it with `null`. For tests of the UI. */
    fun changeAccountElsewhere(userName: String, to: AccountState?) = memoryAccounts.changeElsewhere(userName, to)

    /** A room of this session as each friend sees it. For tests of the UI. */
    fun seeAsFriend(wing: Wing = Wing.BOOKS): VisitedLibrary? = state.signedIn?.let { state.roomsForFriends(state.session(), memoryFriends).room(wing) }

    /** The addresses of the friends of this session. For tests of the UI. */
    fun friendAddresses(): List<String> = memoryFriends.view(state.session().account.id).friends.map { it.address }

    /** The addresses of the sent requests of this session. For tests of the UI. */
    fun requestAddresses(): List<String> = memoryFriends.view(state.session().account.id).sentRequests.map { it.address }

    /** The number of the open invite links of this session. For tests of the UI. */
    fun openInviteCount(): Int = memoryFriends.view(state.session().account.id).invites.count { it.state == InviteState.OPEN }

    /** A user of this instance declines the request of the demo account. For tests of the UI. */
    fun declineRequest(userName: String) {
        val account = state.accounts.getValue(userName).account
        val letter = memoryFriends.view(account.id).letters.single { it.address.substringBefore('@') == DEMO_USER_NAME }
        memoryFriends.declineLetter(account.id, letter.id)
    }

    /** A user of this instance sends a request to the demo account. For tests of the UI. */
    fun requestFrom(userName: String) {
        memoryFriends.sendRequest(state.accounts.getValue(userName).account.id, DEMO_USER_NAME, invite = null)
    }

    /** So many people of other instances ask the demo account. The instance keeps at most 100 requests. For tests of the UI. */
    fun requestFromMany(count: Int) {
        repeat(count) { index ->
            val address = "asker-${index + 1}@many.example"
            otherInstances.addUser(address, "Asker ${index + 1}")
            otherInstances.sendRequest(address, DEMO_USER_NAME)
        }
    }

    /**
     * What a user of this instance knows about the demo account: each sent request and each friendship, without its times and its ID. For tests of
     * the UI: the user must not see a decline or a block (P-046).
     */
    fun knownBySender(userName: String): List<String> {
        val view = memoryFriends.view(state.accounts.getValue(userName).account.id)
        fun String.isDemo() = substringBefore('@') == DEMO_USER_NAME
        return view.sentRequests.filter { it.address.isDemo() }.map { "${it.state} ${(it.expiresAt - it.sentAt).inWholeDays} days, new lock: ${it.newLock != null}" } +
            view.friends.filter { it.address.isDemo() }.map { "friend ${it.condition}" } +
            view.letters.filter { it.address.isDemo() }.map { "letter ${it.kind}" }
    }

    init {
        if (seed == MemorySeed.DEMO) {
            state.addDemoRecords()
            if (generatedBooks > 0) state.addGeneratedAccount(signedIn, generatedBooks) else state.addDemoAccount(signedIn)
            state.fillCrate(Wing.BOOKS, cratedBooks)
            state.addDemoWings(state.accounts.getValue(DEMO_USER_NAME), openWings, generatedBooks)
            if (Wing.VIDEO in openWings) state.fillCrate(Wing.VIDEO, cratedBooks)
            if (Wing.BOOKS !in openWings) state.accounts.getValue(DEMO_USER_NAME).leaveOut(Wing.BOOKS)
            if (demoFriends != DemoFriends.NONE) addDemoFriends()
            if (demoFriends == DemoFriends.EACH_SWITCH) addFriendsWithEachSwitch()
            if (demoFriends == DemoFriends.EACH_ROOM) addFriendsWithRooms()
            addManyFriends(friendCount)
            addManyReaders(readerCount)
        }
    }

    companion object {
        /** The user name and the password of the account in [MemorySeed.DEMO]. */
        private const val GROUP_OF_POSITIONS = 50
        private const val STACK_OF_GROUP = 5
        const val DEMO_USER_NAME = "reader"
        const val DEMO_PASSWORD = "art-library-demo"
    }
}

enum class DemoFriends {
    NONE,

    /** The friends, the requests, and the letters of [addDemoFriends]. */
    EACH_STATE,

    /** Also one friend on this instance for each combination of the four sharing switches. */
    EACH_SWITCH,

    /** Also the friends of [addFriendsWithRooms]: with films and games, with a closed room, and one who shows nothing yet. */
    EACH_ROOM,
}

enum class MemorySeed {
    /** One account, which is the administrator, with 40 books on three shelves and on the cart, and the records of [addDemoRecords]. */
    DEMO,

    /** No accounts. The lookup and the search still find books. */
    EMPTY,
}

/** Runs one call at a time, so a call sees no unfinished change. */
internal class MemoryCalls(private val delay: Duration) {
    private val mutex = Mutex()

    suspend operator fun <T> invoke(call: () -> T): T {
        delay(delay)
        return mutex.withLock { call() }
    }
}

/** The numbers of generated ISBNs that no catalog has, see [InMemoryGateway.addDelivery]. */
private const val UNKNOWN_ISBNS = 85_000_000
