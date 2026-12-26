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
import io.github.mr3zee.artlibrary.client.library.WingsStore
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
 * @property hidden the own items that no friend sees, one entry for each open room of the reader, in the order of the rooms. It has a room that is
 *   closed for friends too: its items stay hidden after the reader opens it.
 * @property canTryAgain [SharingViewModel.tryAgain] can do the failed action again
 */
data class SharingState(
    val loading: Loading = Loading.NotStarted,
    val switches: SharingSwitches? = null,
    val wings: List<WingSharing> = emptyList(),
    val mustReview: Boolean = false,
    val reviewCount: Int = 0,
    val hidden: List<HiddenRoom> = emptyList(),
    val isSaving: Boolean = false,
    val problem: Problem? = null,
    val canTryAgain: Boolean = false,
)

/**
 * The five sharing switches of the reader, the rooms that friends see, and the lists of the hidden items. `OpenBookViewModel.setHidden` hides the open
 * book, and `OpenItemViewModel.setHidden` the open item of another kind.
 *
 * It has no copy of a library: the lists come from the stores that the rooms use too.
 *
 * @param wings the own rooms
 * @param library the own library of a room
 */
class SharingViewModel(
    private val store: SharingStore,
    private val wings: WingsStore,
    private val library: (Wing) -> LibraryStore,
    private val api: SharingApi,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<SharingState>(SharingState(), dispatcher) {
    private var owner = store.state.value.owner

    /** The action of [SharingState.problem], when it can work later. */
    private var retry: (() -> Unit)? = null

    /** The last list of each open room with the library that it comes from, so a change in one room doesn't read the others again. */
    private val lists = mutableMapOf<Wing, Pair<Library, List<HiddenItem>>>()

    /** The own rooms. After the end of the session, there is none. */
    private val openRooms: List<Wing> get() = wings.state.value.wings?.opened.orEmpty()

    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { show() } }
        scope.launch { wings.state.collect { show() } }
        for (wing in Wing.entries) scope.launch { library(wing).state.collect { show() } }
        scope.launch { store.load() }
    }

    /**
     * Call it each time that the switches come into view, because the rooms and the number of reviews change with the library. It also loads the library
     * of each own room that isn't there yet, for the lists of the hidden items.
     */
    fun refresh() {
        show(problem = null)
        scope.launch { store.refresh() }
        scope.launch {
            wings.load()
            for (wing in openRooms) launch { library(wing).load() }
        }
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

    /** Shows a hidden item of an own room to all friends again, or hides it. */
    fun setHidden(itemId: String, isHidden: Boolean) {
        show(problem = null)
        val library = openRooms.map(library).find { it.state.value.library?.item(itemId) != null } ?: return
        if (library.state.value.library?.item(itemId)?.hidden == isHidden) return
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
            hidden = readHidden(),
            isSaving = stored.wanted != null || stored.wantedWings.isNotEmpty(),
            problem = problem.takeIf { isOwner },
            canTryAgain = retry != null,
        )
    }

    /** Reads the stores as they are now, so nothing of another reader stays in the lists. */
    private fun readHidden(): List<HiddenRoom> {
        val rooms = openRooms
        lists.keys.retainAll(rooms.toSet())
        return rooms.map { wing ->
            val stored = library(wing).state.value
            val library = stored.library
            if (library == null) {
                lists -= wing
                return@map HiddenRoom(wing, items = null, (stored.loading as? Loading.Failed)?.message)
            }
            val items = lists[wing]?.takeIf { it.first === library }?.second ?: library.hiddenItems()
            lists[wing] = library to items
            HiddenRoom(wing, items)
        }
    }
}
