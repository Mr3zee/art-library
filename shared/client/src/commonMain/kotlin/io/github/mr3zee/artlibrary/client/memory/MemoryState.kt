package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.library.ApplyResult
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.with
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.domain.FIRST_SHELF_NAME
import kotlin.time.Clock
import kotlin.time.Instant

internal class MemoryAccount(var account: Account, var password: String, library: Library, createdAt: Instant) {
    /** Has no current editions, because an edition can change without a change of the library. */
    var library: Library = library
        private set

    /** The number of each read ID. A larger number means that the read was added later. */
    val readNumbers = mutableMapOf<String, Int>()

    /** The place of each custom status, also of a cut one. A larger number means that the status was added later. */
    val statusNumbers = mutableMapOf<String, Int>()

    var kept = KeptThings()
        private set

    /** The place of each crossed-out line, by its ID. */
    val lineNumbers = mutableMapOf<String, LineNumbers>()

    /** An administrator turned the account off. */
    var isOff = false

    /** The code of the open password link and its end. */
    var passwordLink: Pair<String, Instant>? = null

    val createdAt: Instant = createdAt.withoutNanos()

    /** The next change fails as if the server had a problem. */
    var failsNextChange = false

    /**
     * Stores [change] and returns it with its revision.
     *
     * @param kept the things that can come back after the change. The change gets what is new in them.
     */
    fun apply(change: LibraryChange, kept: KeptThings = this.kept): LibraryChange {
        if (failsNextChange) {
            failsNextChange = false
            throw GatewayException("The server has a problem.", status = 503)
        }
        for (status in change.customStatuses.orEmpty()) {
            if (status.id !in statusNumbers) statusNumbers[status.id] = statusNumbers.size
        }
        val crated = (change.crate ?: library.crate).mapTo(mutableSetOf()) { it.item.id }
        val next = change.copy(
            revision = library.revision + 1,
            shelves = change.shelves.map { it.copy(handOrder = kept.handOrders[it.id].orEmpty()) },
            oldShelves = if (kept.oldShelves == this.kept.oldShelves) null else kept.oldShelves.map { it.toApi(crated) },
            cutStatuses = if (kept.cutStatuses == this.kept.cutStatuses) null else kept.cutStatuses.map { it.toApi() },
        )
        library = (library.with(next) as ApplyResult.Applied).library
        this.kept = kept
        return next
    }
}

/**
 * @property read the number of the old read, or `null` for an opinion and for private notes
 * @property line a larger number means that the user crossed the line out later
 */
internal class LineNumbers(val read: Int?, val line: Int)

/** An edition in the catalog. [createdBy] is the account ID for a manual edition. */
internal class StoredEdition(val edition: BookEdition, val createdBy: String? = null)

/** An invite for the instance. It has no effect while the account of [createdBy] is off. */
internal class StoredInvite(val createdBy: MemoryAccount, val expiresAt: Instant)

/** The database of a real instance stores microseconds. */
internal fun Instant.withoutNanos(): Instant = Instant.fromEpochSeconds(epochSeconds, nanosecondsOfSecond / 1_000 * 1_000)

internal class MemoryState(val registrationMode: RegistrationMode, val clock: Clock) {
    /** The accounts by user name. */
    val accounts = mutableMapOf<String, MemoryAccount>()
    val invites = mutableMapOf<String, StoredInvite>()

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

    /** The films, the series, and the games by their IDs. */
    val records = mutableMapOf<String, StoredRecord>()

    private var lastNumber = 0

    fun nextNumber(): Int = ++lastNumber

    fun nextId(kind: String): String = "$kind-${nextNumber()}"

    fun session(): MemoryAccount = signedIn ?: fail(401, ApiErrorCode.UNAUTHENTICATED, "Sign in first.")

    fun createAccount(userName: String, password: String, displayName: String): MemoryAccount {
        val account = Account(
            id = nextId("account"),
            userName = userName,
            displayName = displayName,
            role = if (accounts.isEmpty()) AccountRole.ADMINISTRATOR else AccountRole.MEMBER,
        )
        val shelf = Shelf(nextId("shelf"), FIRST_SHELF_NAME, itemIds = emptyList())
        val library = Library(
            shelves = listOf(shelf),
            cart = emptyList(),
            items = emptyList(),
            customStatuses = emptyList(),
            editions = emptyList(),
            revision = 0,
            accountId = account.id,
        )
        return MemoryAccount(account, password, library, clock.now()).also { accounts[userName] = it }
    }

    fun store(edition: BookEdition): BookEdition =
        editions.getOrPut(edition.id) { StoredEdition(edition) }.edition
}
