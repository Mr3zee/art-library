package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.library.ChangeResult
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.client.library.item
import io.github.mr3zee.artlibrary.client.library.save
import io.github.mr3zee.artlibrary.client.library.withoutItem
import io.github.mr3zee.artlibrary.client.toProblem
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * @property copies the books that the reader copied and didn't take home yet, the first one first. They are in the own library already.
 * @property copying the IDs of the friend's books that the app copies now
 * @property last the result of the last copy, or `null`
 * @property problem the reason why the reader couldn't take the last copy out again, or `null`. The copy is in [copies] then.
 */
data class CopyState(
    val copies: List<OwnCopy> = emptyList(),
    val copying: Set<String> = emptySet(),
    val last: CopyOutcome? = null,
    val problem: Problem? = null,
)

/** It has nothing about the friend. @property itemId the ID in the own library */
data class OwnCopy(val itemId: String, val place: ItemPlace)

/**
 * @property visitedItemId the friend's book
 * @property itemId the ID of the copy in the own library, or `null` without a new book
 * @property number is different for each result
 * @property problem more about [CopyKind.FAILED] and [CopyKind.NOT_PLACED], or `null`
 */
data class CopyOutcome(
    val visitedItemId: String,
    val kind: CopyKind,
    val number: Int,
    val itemId: String? = null,
    val problem: Problem? = null,
)

/** @property message for the user */
enum class CopyKind(val message: Message) {
    ADDED(ClientMessages.copyAdded()),
    ADDED_WITHOUT_COVER(ClientMessages.copyWithoutCover()),
    ALREADY_IN_LIBRARY(ClientMessages.copyAlreadyThere()),
    IN_CRATE(ClientMessages.copyInCrate()),
    SOURCE_NOT_AVAILABLE(ClientMessages.copyLater()),

    /** The next [CopyStore.copy] of this book does only the last step again. */
    NOT_PLACED(ClientMessages.copyAgain()),
    FAILED(ClientMessages.copyAgain()),
}

/**
 * Copies books of the friend in [visit] to the own library. The copies go through the [LibraryStore], so the own room has them at once. A copy
 * that runs ends also when the visit ends.
 */
class CopyStore(
    api: GatewayApi,
    private val visit: VisitStore,
    private val library: LibraryStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) {
    private val scope = CoroutineScope(SupervisorJob() + dispatcher)
    private val mutableState = MutableStateFlow(CopyState())
    val state: StateFlow<CopyState> = mutableState.asStateFlow()

    private val copier = WishlistCopy(api.books, StoredLibraryApi(api.library, library), api.visits)

    /** One copy at a time, so two copies of one book never make two books. */
    private val turn = Mutex()

    /** The editions of the copies that have no place yet, by the ID of the friend's book. */
    private val unplaced = mutableMapOf<String, BookEdition>()
    private var number = 0

    init {
        visit.onEnd = ::forgetVisit
    }

    /** @param target the place in the own library. Without a value, the copy goes to the wishlist (P-047). */
    fun copy(visitedItemId: String, target: ItemTarget = WishlistCopy.END_OF_CART) {
        val host = visit.visit.value.host ?: return
        // Films, series, and games have no copy yet.
        val item = visit.item(visitedItemId)?.takeIf { it.record is VisitedEdition } ?: return
        if (visitedItemId in state.value.copying) return
        mutableState.value = state.value.copy(copying = state.value.copying + visitedItemId)
        scope.launch {
            val outcome = turn.withLock { copyNow(host.friendId, item, target) }
            val stored = state.value
            // The visit can have ended, and then nothing about the friend's book stays.
            val isHere = visit.visit.value.host?.friendId == host.friendId && visitedItemId in stored.copying
            val itemId = outcome.itemId
            mutableState.value = stored.copy(
                copies = if (itemId == null) stored.copies else stored.copies + OwnCopy(itemId, target.place),
                copying = stored.copying - visitedItemId,
                last = if (isHere) outcome else stored.last,
            )
        }
    }

    private suspend fun copyNow(friendId: String, item: VisitedItem, target: ItemTarget): CopyOutcome {
        fun outcome(kind: CopyKind, itemId: String? = null, problem: Problem? = null) = CopyOutcome(item.id, kind, ++number, itemId, problem)

        // After an unknown result, the own library must be current before the next try.
        library.load()
        val stored = library.state.value
        val own = stored.current ?: run {
            val message = (stored.loading as? Loading.Failed)?.message ?: ClientMessages.problemUnavailable()
            return outcome(CopyKind.FAILED, problem = Problem(ProblemKind.UNAVAILABLE, message))
        }
        val edition = unplaced[item.id]
        val result = try {
            if (edition == null) copier.copy(friendId, item, own, target)
            else if (own.items.any { it.recordId == edition.id }) CopyResult.AlreadyInLibrary
            else if (own.isInCrate(edition)) CopyResult.InCrate
            else copier.place(edition, own, target)
        } catch (e: GatewayException) {
            currentCoroutineContext().ensureActive()
            return outcome(CopyKind.FAILED, problem = e.toProblem())
        }
        currentCoroutineContext().ensureActive()
        unplaced -= item.id
        return when (result) {
            is CopyResult.Added -> outcome(if (result.isCoverMissing) CopyKind.ADDED_WITHOUT_COVER else CopyKind.ADDED, result.response.itemId)
            CopyResult.AlreadyInLibrary -> outcome(CopyKind.ALREADY_IN_LIBRARY)
            CopyResult.InCrate -> outcome(CopyKind.IN_CRATE)
            CopyResult.SourceNotAvailable -> outcome(CopyKind.SOURCE_NOT_AVAILABLE)
            is CopyResult.NotPlaced -> {
                // The server can have saved the book, and only the answer is lost.
                val saved = library.state.value.current?.items?.find { it.recordId == result.edition.id }
                if (saved != null) return outcome(CopyKind.ADDED, saved.id)
                if (visit.visit.value.host?.friendId == friendId) unplaced[item.id] = result.edition
                outcome(CopyKind.NOT_PLACED, problem = result.error.toProblem())
            }
        }
    }

    /**
     * Takes a copy out of the own library again. The book is still at the friend, so it doesn't go through the crate. The server refuses it for a
     * copy on a shelf, and for a copy with a text of the reader.
     */
    fun takeBack(itemId: String) {
        val copy = state.value.copies.find { it.itemId == itemId } ?: return
        mutableState.value = state.value.copy(copies = state.value.copies - copy, problem = null)
        scope.launch {
            val problem = library.save(
                preview = { it.withoutItem(itemId) },
                send = { removeItem(itemId) },
                isSaved = { it.item(itemId) == null },
            ) ?: return@launch
            // Another device can have removed the copy.
            if (library.state.value.library?.item(itemId) == null) return@launch
            mutableState.value = state.value.copy(copies = state.value.copies + copy, problem = problem)
        }
    }

    fun dismissProblem() {
        mutableState.value = state.value.copy(problem = null)
    }

    /** The reader is at home, and the copies are at their places. */
    fun unpack() {
        mutableState.value = state.value.copy(copies = emptyList())
    }

    fun dismissLast() {
        mutableState.value = state.value.copy(last = null)
    }

    /** The visit ended. The copies stay, and everything about the friend's books goes away. */
    private fun forgetVisit() {
        unplaced.clear()
        mutableState.value = CopyState(copies = state.value.copies)
    }

    /** The session ended. */
    internal fun clear() {
        scope.coroutineContext.cancelChildren()
        unplaced.clear()
        mutableState.value = CopyState()
    }
}

/** Sends a new book through the store, so that the store has it with the correct revision. */
private class StoredLibraryApi(private val api: LibraryApi, private val store: LibraryStore) : LibraryApi by api {
    override suspend fun addItem(recordId: String, target: ItemTarget, edition: GameCopy?): AddItemResponse {
        var response: AddItemResponse? = null
        var failure: GatewayException? = null
        val result = store.change(preview = { it }) {
            try {
                api.addItem(recordId, target, edition).also { response = it }.change
            } catch (e: GatewayException) {
                failure = e
                throw e
            }
        }
        response?.let { return it }
        // Without a call to the server, the store had no current library.
        throw failure ?: GatewayException("The own library isn't loaded.", isSent = false, reason = (result as? ChangeResult.Rejected)?.message ?: ClientMessages.problemUnavailable())
    }
}
