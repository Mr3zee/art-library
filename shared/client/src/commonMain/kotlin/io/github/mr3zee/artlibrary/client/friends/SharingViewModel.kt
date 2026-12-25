package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.WingSharing
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.canPass
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.client.library.item
import io.github.mr3zee.artlibrary.client.library.save
import io.github.mr3zee.artlibrary.client.library.withHidden
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * What friends see. The switches are the same for all friends.
 *
 * @property switches `null` before the first load
 * @property wings one line for each open room of the reader, in the order of the rooms: "friends see this room"
 * @property mustReview show the switches before the first friend request, the first acceptance, and the first invite link
 * @property reviewCount the number of reviews that friends can read when their switch is on
 * @property hiddenBooks the own books that no friend sees, in no order
 * @property canTryAgain [SharingViewModel.tryAgain] can do the failed action again
 */
data class SharingState(
    val loading: Loading = Loading.NotStarted,
    val switches: SharingSwitches? = null,
    val wings: List<WingSharing> = emptyList(),
    val mustReview: Boolean = false,
    val reviewCount: Int = 0,
    val hiddenBooks: List<HiddenBook> = emptyList(),
    val isSaving: Boolean = false,
    val problem: Problem? = null,
    val canTryAgain: Boolean = false,
)

/** @property title `null` when the catalog doesn't have the book */
data class HiddenBook(val itemId: String, val title: String?, val authors: List<String>)

/**
 * The five sharing switches of the reader, the rooms that friends see, and the list of the hidden books. `OpenBookViewModel.setHidden` hides the open book.
 *
 * @param library the own library
 */
class SharingViewModel(
    private val store: SharingStore,
    private val library: LibraryStore,
    private val api: SharingApi,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<SharingState>(SharingState(), dispatcher) {
    private var owner = store.state.value.owner

    /** The action of [SharingState.problem], when it can work later. */
    private var retry: (() -> Unit)? = null

    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { show() } }
        scope.launch { library.state.collect { show() } }
        scope.launch { store.load() }
    }

    /** Call it each time that the switches come into view, because the rooms and the number of reviews change with the library. */
    fun refresh() {
        show(problem = null)
        scope.launch { store.refresh() }
    }

    fun showRatings(isShown: Boolean) {
        change { it.copy(showRatings = isShown) }
    }

    fun showDates(isShown: Boolean) {
        change { it.copy(showDates = isShown) }
    }

    fun showReviews(isShown: Boolean) {
        change { it.copy(showReviews = isShown) }
    }

    fun showWishlist(isShown: Boolean) {
        change { it.copy(showWishlist = isShown) }
    }

    fun showProgress(isShown: Boolean) {
        change { it.copy(showProgress = isShown) }
    }

    /** Opens an own room for all friends, or closes it. It doesn't end [SharingState.mustReview]. */
    fun shareWing(wing: Wing, isShared: Boolean) {
        if (store.state.value.wings.find { it.wing == wing }?.isShared != !isShared) return
        send(again = { shareWing(wing, isShared) }) { setWingShared(wing, isShared) }
    }

    /** The user saw the switches and leaves them as they are. It ends [SharingState.mustReview]. */
    fun confirm() {
        change { it }
    }

    /** Does the failed action again. Without [SharingState.canTryAgain], it does nothing. */
    fun tryAgain() {
        val retry = retry ?: return
        show(problem = null)
        retry()
    }

    /** Shows a hidden book to all friends again, or hides it. */
    fun setHidden(itemId: String, isHidden: Boolean) {
        show(problem = null)
        val item = library.state.value.library?.item(itemId) ?: return
        if (item.hidden == isHidden) return
        val owner = owner
        scope.launch {
            val problem = library.save(
                preview = { it.withHidden(itemId, isHidden) },
                send = { api.setHidden(itemId, isHidden) },
                isSaved = { it.item(itemId)?.hidden == isHidden },
            )
            if (problem != null && owner == store.state.value.owner) fail(problem) { setHidden(itemId, isHidden) }
        }
    }

    fun dismissProblem() {
        show(problem = null)
    }

    private fun change(change: (SharingSwitches) -> SharingSwitches) {
        val switches = store.state.value.switches ?: return
        // Another device can change another switch before the second try, so it starts from the switches of then.
        send(again = { change(change) }) { setSwitches(change(switches)) }
    }

    private fun send(again: () -> Unit, save: suspend SharingStore.() -> GatewayException?) {
        show(problem = null)
        val owner = owner
        scope.launch {
            val error = store.save() ?: return@launch
            if (owner == store.state.value.owner) fail(error.toFriendProblem(), again)
        }
    }

    private fun fail(problem: Problem, again: () -> Unit) {
        retry = again.takeIf { problem.canPass }
        show(problem)
    }

    private fun show(problem: Problem? = state.value.problem) {
        val stored = store.state.value
        val isOwner = stored.owner == owner
        owner = stored.owner
        if (problem == null || !isOwner) retry = null
        mutableState.value = SharingState(
            loading = stored.loading,
            switches = stored.switches,
            wings = stored.wings,
            mustReview = stored.settings?.reviewed == false,
            reviewCount = stored.settings?.reviewCount ?: 0,
            hiddenBooks = library.state.value.library?.hiddenBooks().orEmpty(),
            isSaving = stored.wanted != null || stored.wantedWings.isNotEmpty(),
            problem = problem.takeIf { isOwner },
            canTryAgain = retry != null,
        )
    }
}

private fun Library.hiddenBooks(): List<HiddenBook> = items.filter { it.hidden }.map { item ->
    val edition = editions.find { it.id == item.recordId }
    HiddenBook(item.id, edition?.title, edition?.authors.orEmpty())
}
