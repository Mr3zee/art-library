package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.library.ApplyResult
import io.github.mr3zee.artlibrary.api.library.CratedBook
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.Delivery
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.with
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.library.BookcaseShape
import io.github.mr3zee.artlibrary.client.library.TaggedLibrary
import io.github.mr3zee.artlibrary.client.library.packedTrays
import io.github.mr3zee.artlibrary.domain.RecordLimits
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.firstShelfName
import kotlin.time.Clock
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant

internal class MemoryAccount(private val state: MemoryState, var account: Account, var password: String, createdAt: Instant) {
    /** In the order of the rooms. A new account has none. */
    var wings: List<MemoryWing> = emptyList()
        private set

    /** An administrator turned the account off. */
    var isOff = false

    /** The code of the open password link and its end. */
    var passwordLink: Pair<String, Instant>? = null

    /** This administrator shut the ledger at this time. */
    var accountsSeenAt: Instant? = null

    /** The IDs of the letters that the reader opened, the oldest one first. */
    val openedLetters = mutableSetOf<String>()

    val createdAt: Instant = createdAt.withoutNanos()

    /** The next change of a library, of a record by hand, or of what friends see, the next opening of a room, or the next sign-out fails as if the server had a problem. */
    var failsNextChange = false

    /** Each change calls it first. */
    fun failIfAsked() {
        if (!failsNextChange) return
        failsNextChange = false
        throw GatewayException("The server has a problem.", status = 503)
    }

    /** The answer is the same for a wing that the instance doesn't have. */
    fun wing(wing: Wing): MemoryWing = wings.find { it.wing == wing } ?: notFound("This doesn't exist.")

    fun open(wing: Wing, shelfId: String) {
        val library = Library(
            wing = wing,
            shelves = listOf(Shelf(shelfId, firstShelfName(wing), itemIds = emptyList())),
            cart = emptyList(),
            items = emptyList(),
            customStatuses = emptyList(),
            editions = emptyList(),
            revision = 0,
            accountId = account.id,
        )
        wings = wings + MemoryWing(state, this, library)
    }

    /** The demo has an account without this wing. No reader can close a wing. */
    fun leaveOut(wing: Wing) {
        wings = wings.filter { it.wing != wing }
    }

    /** @param order each opened wing exactly once */
    fun reorder(order: List<Wing>) {
        wings = order.map(::wing)
    }
}

internal class MemoryWing(private val state: MemoryState, private val account: MemoryAccount, library: Library) {
    val wing: Wing = library.wing

    /** Friends see the wing. They see a new one at once (P-163). */
    var isShared = true

    /** Has no current editions and records, because they can change without a change of the library. */
    var library: Library = library
        private set

    /** The last answer to a load, with its tag. */
    var tagged: TaggedLibrary? = null

    /** The number of each read ID. A larger number means that the read was added later. */
    val readNumbers = mutableMapOf<String, Int>()

    /** The place of each custom status, also of a cut one. A larger number means that the status was added later. */
    val statusNumbers = mutableMapOf<String, Int>()

    var kept = KeptThings()
        private set

    /** The ID of the delivery that a call with this key made. */
    val deliveryKeys = mutableMapOf<String, String>()

    /** The place of each crossed-out line, by its ID. */
    val lineNumbers = mutableMapOf<String, LineNumbers>()

    /**
     * Stores [change] and returns it with its revision.
     *
     * @param kept the things that can come back after the change. The change gets what is new in them.
     */
    fun apply(change: MemoryChange, kept: KeptThings = this.kept): LibraryChange {
        account.failIfAsked()
        for (status in change.customStatuses.orEmpty()) {
            if (status.id !in statusNumbers) statusNumbers[status.id] = statusNumbers.size
        }
        val crated = (change.crate ?: library.crate).mapTo(mutableSetOf()) { it.item.id }
        val deliveries = deliveriesAfter(change)
        val next = LibraryChange(
            wing = wing,
            revision = library.revision + 1,
            items = change.items,
            removedItemIds = change.removedItemIds,
            shelves = change.shelves.map { it.copy(handOrder = kept.handOrders[it.id].orEmpty()) },
            shelfOrder = change.shelfOrder,
            cart = change.cart,
            cartTrays = change.cartTrays,
            customStatuses = change.customStatuses,
            editions = change.editions,
            crate = change.crate,
            oldShelves = if (kept.oldShelves == this.kept.oldShelves) null else kept.oldShelves.map { it.toApi(crated) },
            cutStatuses = if (kept.cutStatuses == this.kept.cutStatuses) null else kept.cutStatuses.map { it.toApi() },
            records = change.records,
            deliveries = deliveries - library.deliveries.toSet(),
            deliveryOrder = if (deliveries == library.deliveries) null else deliveries.map { it.id },
        )
        val changed = (library.with(next) as ApplyResult.Applied).library
        val packed = if (next.cart != null && next.cartTrays == null) state.withRecords(changed).packedTrays(BookcaseShape()) else null
        library = if (packed == null) changed else changed.copy(cartTrays = packed)
        this.kept = kept
        return if (packed == null) next else next.copy(cartTrays = packed)
    }

    /** Each change goes through here, so a changed item always loses its way back to the delivery (P-269). */
    private fun deliveriesAfter(change: MemoryChange): List<Delivery> {
        val changedIds = (change.items.map { it.id } + change.removedItemIds).toSet()
        val waysBack = library.deliveries.flatMap { it.lines }.mapNotNull { it.itemId }
        val ended = waysBack.filter { it in changedIds }.toSet()
        return (change.deliveries ?: library.deliveries).mapNotNull { delivery ->
            val lines = delivery.lines.filter { it.itemId !in ended }
            if (lines.isEmpty()) null
            else delivery.copy(lines = lines, ready = delivery.ready || lines.none { it.state == DeliveryLineState.OPEN })
        }
    }
}

/** The parts of a [LibraryChange] that a call decides. [MemoryWing.apply] adds the other ones. */
internal data class MemoryChange(
    val items: List<LibraryItem> = emptyList(),
    val removedItemIds: List<String> = emptyList(),
    val shelves: List<Shelf> = emptyList(),
    val shelfOrder: List<String>? = null,
    val cart: List<String>? = null,
    /** `null` with a new [cart]: the items fill the trays without a gap. */
    val cartTrays: List<Int>? = null,
    val customStatuses: List<CustomStatus>? = null,
    val editions: List<BookEdition> = emptyList(),
    val crate: List<CratedBook>? = null,
    val records: List<MediaRecord> = emptyList(),
    /** All deliveries after the call. [MemoryWing.apply] deletes the empty ones. */
    val deliveries: List<Delivery>? = null,
)

/**
 * @property read the number of the old read, or `null` for an opinion and for private notes
 * @property line a larger number means that the user crossed the line out later
 */
internal class LineNumbers(val read: Int?, val line: Int)

/** An edition in the catalog. [createdBy] is the account ID for a manual edition, and [createdAt] is its time. */
internal class StoredEdition(val edition: BookEdition, val createdBy: String? = null, val createdAt: Instant? = null)

/** An invite for the instance. It has no effect while the account of [createdBy] is off. */
internal class StoredInvite(val id: String, val createdBy: MemoryAccount, val expiresAt: Instant)

/** The database of a real instance stores microseconds. */
internal fun Instant.withoutNanos(): Instant = Instant.fromEpochSeconds(epochSeconds, nanosecondsOfSecond / 1_000 * 1_000)

internal class MemoryState(var registrationMode: RegistrationMode, val clock: Clock) {
    /** The accounts by user name. */
    val accounts = mutableMapOf<String, MemoryAccount>()
    val invites = mutableMapOf<String, StoredInvite>()

    fun instance() = InstanceInfo("Demo library", registrationMode, hasAccounts = accounts.isNotEmpty())

    /** The names of the deleted accounts. */
    val reservedNames = mutableSetOf<String>()

    /** The account of the session, or `null` without a session. */
    var signedIn: MemoryAccount? = null

    /** The next sign-in or registration fails with it. */
    var nextEntryFailure: GatewayException? = null

    fun failEntry() {
        nextEntryFailure?.let { failure ->
            nextEntryFailure = null
            throw failure
        }
    }

    /** The editions that the lookup and the search find. */
    val sourceEditions: MutableList<BookEdition> = (seedLibraryBooks + seedOtherBooks).mapTo(mutableListOf()) { it.toEdition() }

    /** The next call that needs the book sources fails. */
    var failsNextLookup = false

    /** The stored editions by edition ID. */
    val editions = mutableMapOf<String, StoredEdition>()
    val covers = mutableMapOf<String, RecordCover>()

    /** The keys of the covers that each account uploaded or copied from a friend, by its ID. */
    val uploads = mutableMapOf<String, MutableSet<String>>()

    /** The films, the series, and the games by their IDs. */
    val records = mutableMapOf<String, StoredRecord>()

    /** The books, films, series, and games by hand count together. */
    fun requirePlaceToday(account: String) {
        val dayAgo = clock.now() - 1.days
        val times = editions.values.filter { it.createdBy == account }.mapNotNull { it.createdAt } +
            records.values.filter { it.createdBy == account }.map { it.createdAt }
        if (times.count { it > dayAgo } >= RecordLimits.MAX_NEW_RECORDS_PER_DAY) {
            fail(
                429,
                ApiErrorCode.TOO_MANY_REQUESTS,
                "The account wrote too many records today.",
                ApiErrorReason.RECORDS_OF_THE_DAY,
                ApiErrorValues(max = RecordLimits.MAX_NEW_RECORDS_PER_DAY),
            )
        }
    }

    private var lastNumber = 0

    fun nextNumber(): Int = ++lastNumber

    private var lastTag = 0

    fun nextTag(): Int = ++lastTag

    fun nextId(kind: String): String = "$kind-${nextNumber()}"

    fun session(): MemoryAccount = signedIn ?: fail(401, ApiErrorCode.UNAUTHENTICATED, "Sign in first.")

    fun createAccount(userName: String, password: String, displayName: String, createdAt: Instant = clock.now()): MemoryAccount {
        val account = Account(
            id = nextId("account"),
            userName = userName,
            displayName = displayName,
            role = if (accounts.isEmpty()) AccountRole.ADMINISTRATOR else AccountRole.MEMBER,
        )
        return MemoryAccount(this, account, password, createdAt).also { accounts[userName] = it }
    }

    fun openWing(account: MemoryAccount, wing: Wing): MemoryWing {
        if (account.wings.none { it.wing == wing }) account.open(wing, nextId("shelf"))
        return account.wing(wing)
    }

    /** The library with its current editions or records. A stored library doesn't have them, and without them, a thing doesn't have its real size. */
    fun withRecords(library: Library): Library {
        val waiting = library.deliveries.flatMap { it.lines }.mapNotNull { it.recordId }
        val ids = ((library.items + library.crate.map { it.item }).map { it.recordId } + waiting).distinct()
        return if (library.wing == Wing.BOOKS) library.copy(editions = ids.mapNotNull { editions[it]?.edition })
        else library.copy(records = ids.mapNotNull { records[it]?.toApi() })
    }

    fun store(edition: BookEdition): BookEdition =
        editions.getOrPut(edition.id) { StoredEdition(edition) }.edition
}
