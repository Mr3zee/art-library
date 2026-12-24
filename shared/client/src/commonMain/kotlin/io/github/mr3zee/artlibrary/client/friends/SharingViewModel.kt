package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.item
import io.github.mr3zee.artlibrary.client.library.save
import io.github.mr3zee.artlibrary.client.library.withHidden
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * What friends see. The switches are the same for all friends.
 *
 * @property switches `null` before the first load
 * @property mustReview show the switches before the first friend request, the first acceptance, and the first invite link
 * @property reviewCount the number of reviews that friends can read when their switch is on
 * @property hiddenBooks the own books that no friend sees, in no order
 */
data class SharingState(
    val loading: Loading = Loading.NotStarted,
    val switches: SharingSwitches? = null,
    val mustReview: Boolean = false,
    val reviewCount: Int = 0,
    val hiddenBooks: List<HiddenBook> = emptyList(),
    val isSaving: Boolean = false,
    val problem: Problem? = null,
)

/** @property title `null` when the catalog doesn't have the book */
data class HiddenBook(val itemId: String, val title: String?, val authors: List<String>)

/**
 * The four sharing switches of the reader, and the list of the hidden books. `OpenBookViewModel.setHidden` hides the open book.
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

    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { show() } }
        scope.launch { library.state.collect { show() } }
        scope.launch { store.load() }
    }

    /** Call it each time that the switches come into view, because the number of reviews changes with the library. */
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

    /** The user saw the switches and leaves them as they are. It ends [SharingState.mustReview]. */
    fun confirm() {
        change { it }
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
            if (problem != null && owner == store.state.value.owner) show(problem = problem)
        }
    }

    fun dismissProblem() {
        show(problem = null)
    }

    private fun change(change: (SharingSwitches) -> SharingSwitches) {
        val switches = store.state.value.switches ?: return
        show(problem = null)
        val owner = owner
        scope.launch {
            val error = store.setSwitches(change(switches)) ?: return@launch
            if (owner == store.state.value.owner) show(problem = error.toFriendProblem())
        }
    }

    private fun show(problem: Problem? = state.value.problem) {
        val stored = store.state.value
        val isOwner = stored.owner == owner
        owner = stored.owner
        mutableState.value = SharingState(
            loading = stored.loading,
            switches = stored.switches,
            mustReview = stored.settings?.reviewed == false,
            reviewCount = stored.settings?.reviewCount ?: 0,
            hiddenBooks = library.state.value.library?.hiddenBooks().orEmpty(),
            isSaving = stored.wanted != null,
            problem = problem.takeIf { isOwner },
        )
    }
}

private fun Library.hiddenBooks(): List<HiddenBook> = items.filter { it.hidden }.map { item ->
    val edition = editions.find { it.id == item.editionId }
    HiddenBook(item.id, edition?.title, edition?.authors.orEmpty())
}
