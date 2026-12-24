package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.client.library.RoomSource
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * What friends see. The switches are the same for all friends.
 *
 * @property switches `null` before the first load
 * @property mustReview show the switches before the first friend request, the first acceptance, and the first invite link
 * @property reviewCount the number of reviews that friends can read when their switch is on
 * @property hiddenBooks the number of own books that no friend sees
 */
data class SharingState(
    val loading: Loading = Loading.NotStarted,
    val switches: SharingSwitches? = null,
    val mustReview: Boolean = false,
    val reviewCount: Int = 0,
    val hiddenBooks: Int = 0,
    val isSaving: Boolean = false,
    val problem: Problem? = null,
)

/**
 * The four sharing switches of the reader. `OpenBookViewModel.setHidden` hides one book.
 *
 * @param library the own library
 */
class SharingViewModel(
    private val store: SharingStore,
    private val library: RoomSource,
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
            hiddenBooks = library.state.value.library?.items?.count { it.hidden } ?: 0,
            isSaving = stored.wanted != null,
            problem = problem.takeIf { isOwner },
        )
    }
}
