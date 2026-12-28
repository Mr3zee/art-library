package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.client.library.RoomSource
import io.github.mr3zee.artlibrary.client.library.StoredLibrary
import io.github.mr3zee.artlibrary.domain.VisitRules
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.time.Clock
import kotlin.time.Duration.Companion.seconds

/**
 * @property host the friend, or `null` at home
 * @property wing the room of the friend that the user visits
 * @property wings the rooms that the friend shows, in the order of the friend. `null`: nobody told it yet.
 * @property progress `null` until the first page arrives
 * @property endedCovers the addresses of the covers of the visits that ended, until [VisitStore.forgetCovers]. The scene must drop these images.
 */
data class VisitState(
    val phase: VisitPhase = VisitPhase.Home,
    val host: VisitHost? = null,
    val progress: VisitProgress? = null,
    val endedCovers: Set<String> = emptySet(),
    val wing: Wing = Wing.BOOKS,
    val wings: List<Wing>? = null,
) {
    /** False: the friend doesn't show this room, and it is empty. Nobody knows why, so say only that it isn't there. */
    val isRoomThere: Boolean get() = wings == null || wing in wings
}

/** Always show the [address] with the [displayName] (T-101). */
data class VisitHost(val friendId: String, val address: String, val displayName: String)

sealed interface VisitPhase {
    /** No visit. */
    data object Home : VisitPhase

    /** The friend's library didn't answer yet. */
    data object Waiting : VisitPhase

    /** The room has the books so far, and the user can use it already. */
    data object Loading : VisitPhase

    /** The room is complete. */
    data object Open : VisitPhase

    /**
     * The room must close. Its books are still there, so that the scene can put them away. It has no reason, because nothing on the way can depend on the
     * reason. Call [VisitStore.finishClosing] at the end.
     */
    data object Closing : VisitPhase

    /** The room is empty, and the user sees the reason. */
    data class Refused(val refusal: VisitRefusal) : VisitPhase
}

/**
 * @property start 1, and one more each time that the friend changes the library during the load. The numbers then begin again.
 * @property pages the pages so far. Nobody knows the number of all pages before the last one, so [share] comes from the books.
 */
data class VisitProgress(val start: Int, val pages: Int, val books: Int, val bookCount: Int) {
    /** The loaded part from 0 to 1. An empty library is complete. */
    val share: Double get() = if (bookCount == 0) 1.0 else books.toDouble() / bookCount
}

/**
 * @property message for the user
 * @property canTryAgain a new try can have a success without a change by a person
 */
enum class VisitRefusal(val message: Message, val canTryAgain: Boolean) {
    OFFLINE(ClientMessages.visitOffline(), true),
    TOO_LARGE(ClientMessages.visitTooLarge(), false),
    CHANGING(ClientMessages.visitChanging(), true),
    LOCK_CHECK(ClientMessages.visitLockCheck(), true),
    PAUSED(ClientMessages.visitPaused(), false),

    /** The same for a removal, a block, and a deleted account. */
    NOT_FRIENDS(ClientMessages.visitNotFriends(), false),
    INCOMPATIBLE(ClientMessages.visitIncompatible(), false),

    /** The own instance or the network doesn't work. */
    UNAVAILABLE(ClientMessages.visitUnavailable(), true),
}

private fun GatewayException.toRefusal(): VisitRefusal = when (error?.code) {
    ApiErrorCode.FRIEND_OFFLINE -> VisitRefusal.OFFLINE
    ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE -> VisitRefusal.TOO_LARGE
    ApiErrorCode.FRIEND_LIBRARY_CHANGED -> VisitRefusal.CHANGING
    ApiErrorCode.FRIEND_LOCK_CHECK -> VisitRefusal.LOCK_CHECK
    ApiErrorCode.FRIEND_PAUSED -> VisitRefusal.PAUSED
    ApiErrorCode.NOT_FRIENDS -> VisitRefusal.NOT_FRIENDS
    ApiErrorCode.FRIEND_INCOMPATIBLE -> VisitRefusal.INCOMPATIBLE
    else -> VisitRefusal.UNAVAILABLE
}

/**
 * The one visit of the reader. It is a [RoomSource], so the read-only view models draw the friend's room from it. The room is only in the memory, and
 * the end of the visit removes all of it.
 *
 * It lives as long as the session, so a visit doesn't depend on a view model.
 */
class VisitStore(
    private val visits: VisitApi,
    private val friends: FriendsStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val clock: Clock = Clock.System,
) : RoomSource {
    private val scope = CoroutineScope(SupervisorJob() + dispatcher)
    private val mutableVisit = MutableStateFlow(VisitState())
    val visit: StateFlow<VisitState> = mutableVisit.asStateFlow()

    private val mutableRoom = MutableStateFlow(StoredLibrary())
    override val state: StateFlow<StoredLibrary> = mutableRoom.asStateFlow()

    private var rooms = VisitedRooms()
    private var work: Job? = null

    /** The end of a room without a confirmation. */
    private var limit: Job? = null
    private var refresh: VisitRefresh? = null
    private var refusal = VisitRefusal.OFFLINE

    /** Runs when the room of a friend goes away. */
    internal var onEnd: () -> Unit = {}

    /** Asks for a newer version now. */
    private val nudges = Channel<Unit>(Channel.CONFLATED)

    /** Goes to a room of a friend. A visit that runs ends first, also while it loads: an account has only 2 places for pages at the server. */
    fun start(friendId: String, wing: Wing = Wing.BOOKS) {
        begin(friendId, VisitState(VisitPhase.Waiting, wing = wing))
    }

    /** Goes to another room of the same friend. The state keeps the friend and the list of the rooms on the way. */
    fun goTo(wing: Wing) {
        val before = visit.value
        val host = before.host ?: return
        if (before.wing == wing) return
        begin(host.friendId, VisitState(VisitPhase.Waiting, host, wing = wing, wings = before.wings))
    }

    private fun begin(friendId: String, state: VisitState) {
        end()
        mutableVisit.value = state.copy(endedCovers = visit.value.endedCovers)
        work = scope.launch { run(friendId, state.wing) }
    }

    /** Asks the same friend again after a refusal. */
    fun tryAgain() {
        val host = visit.value.host ?: return
        if (visit.value.phase is VisitPhase.Refused) start(host.friendId, visit.value.wing)
    }

    /** Confirms the open room now, for example when the window gets the focus, or when the user turns the lamp on. */
    fun refresh() {
        if (visit.value.phase != VisitPhase.Open) return
        // The computer can have slept.
        if (refresh?.let { clock.now() >= it.closesAt } == true) close(refusal) else nudges.trySend(Unit)
    }

    /** Goes home. It drops all data of the friend and cancels the requests. */
    fun leave() {
        end()
        mutableVisit.value = VisitState(endedCovers = visit.value.endedCovers)
    }

    /** The scene put the books of a closing room away. */
    fun finishClosing() {
        if (visit.value.phase != VisitPhase.Closing) return
        val state = visit.value
        end()
        refuse(state.host, refusal)
    }

    /** The session ended. The scene still gets the covers of the last visit. */
    internal fun clear() {
        leave()
    }

    /** The scene dropped the images. */
    fun forgetCovers() {
        mutableVisit.value = visit.value.copy(endedCovers = emptySet())
    }

    /** A visible item of the friend, for a copy. */
    internal fun item(itemId: String): VisitedItem? = rooms.item(itemId)

    private fun end() {
        work?.cancel()
        limit?.cancel()
        work = null
        limit = null
        refresh = null
        while (nudges.tryReceive().isSuccess) continue
        val covers = rooms.coverUrls
        rooms = VisitedRooms()
        mutableRoom.value = StoredLibrary()
        onEnd()
        if (covers.isNotEmpty()) mutableVisit.value = visit.value.copy(endedCovers = visit.value.endedCovers + covers)
    }

    private suspend fun run(friendId: String, wing: Wing) {
        val host = find(friendId) ?: return
        mutableVisit.value = visit.value.copy(host = host)
        val response = try {
            visits.visit(friendId, wing = wing, clock = clock, onPage = ::showPart)
        } catch (e: GatewayException) {
            currentCoroutineContext().ensureActive()
            return close(e.toRefusal())
        }
        // An honest server always sends a room without a known version.
        val library = response.library ?: return close(VisitRefusal.OFFLINE)
        show(VisitPart(library, growing = null))
        mutableVisit.value = visit.value.copy(phase = VisitPhase.Open)
        keepOpen(friendId, wing, response.version)
    }

    /** Returns `null` when the reader has no such friend. The state then has the reason. */
    private suspend fun find(friendId: String): VisitHost? {
        fun known() = friends.state.value.friends?.friends?.find { it.id == friendId }?.let { VisitHost(friendId, it.address, it.displayName) }
        known()?.let { return it }
        friends.refresh()
        currentCoroutineContext().ensureActive()
        known()?.let { return it }
        refuse(host = null, if (friends.state.value.loading == Loading.Done) VisitRefusal.NOT_FRIENDS else VisitRefusal.UNAVAILABLE)
        return null
    }

    private fun showPart(step: VisitStep) {
        val part = step.part() ?: return
        confirm(step)
        show(part)
        mutableVisit.value = visit.value.copy(
            phase = VisitPhase.Loading,
            host = visit.value.host?.copy(displayName = part.library.ownerDisplayName),
            wings = part.library.wings,
            progress = VisitProgress(step.start, step.pages, step.books, step.bookCount),
        )
    }

    private fun show(part: VisitPart) {
        mutableRoom.value = StoredLibrary(
            library = rooms.toLibrary(part.library),
            loading = if (part.growing == null) Loading.Done else Loading.Running,
            growing = part.growing,
            hasCart = part.library.cart != null,
        )
    }

    /** Each page confirms the friendship from the time of its request. */
    private fun confirm(step: VisitStep) {
        val next = VisitRefresh.confirmed(step.sentAt)
        refresh = next
        refusal = VisitRefusal.OFFLINE
        limit?.cancel()
        limit = scope.launch {
            delay(next.closesAt - clock.now())
            close(refusal)
        }
    }

    /** Runs until the room closes. */
    private suspend fun keepOpen(friendId: String, wing: Wing, firstVersion: String) {
        var version = firstVersion
        while (true) {
            val next = refresh ?: return
            // An earlier wish is answered already.
            while (nudges.tryReceive().isSuccess) continue
            withTimeoutOrNull(next.nextRequestAt - clock.now()) { nudges.receive() }
            try {
                // The open room stays as it is until the new one is complete.
                val response = visits.visit(friendId, version, wing, clock) { confirm(it) }
                version = response.version
                response.library?.let { library ->
                    show(VisitPart(library, growing = null))
                    mutableVisit.value = visit.value.copy(
                        host = visit.value.host?.copy(displayName = library.ownerDisplayName),
                        wings = library.wings,
                        progress = visit.value.progress?.copy(books = library.items.size, bookCount = library.items.size),
                    )
                }
            } catch (e: GatewayException) {
                currentCoroutineContext().ensureActive()
                refusal = e.toRefusal()
                refresh = refresh?.afterFailure(e, clock.now()) ?: return close(refusal)
            }
        }
    }

    /** Closes a room with books in two steps, and shows the reason only at the end. */
    private fun close(reason: VisitRefusal) {
        val state = visit.value
        if (state.phase == VisitPhase.Closing) return
        val hasRoom = mutableRoom.value.library != null
        val running = work
        limit?.cancel()
        refusal = reason
        if (!hasRoom) {
            work = null
            refuse(state.host, reason)
        } else {
            mutableVisit.value = state.copy(phase = VisitPhase.Closing)
            work = scope.launch {
                // The data goes away also when the scene doesn't answer.
                delay(CLOSING_LIMIT)
                finishClosing()
            }
        }
        // Last, because this can be the code of the visit itself.
        running?.cancel()
    }

    private fun refuse(host: VisitHost?, reason: VisitRefusal) {
        mutableVisit.value = visit.value.run { VisitState(VisitPhase.Refused(reason), host, endedCovers = endedCovers, wing = wing) }
        // The card of the friend can have a new condition.
        if (reason == VisitRefusal.NOT_FRIENDS || reason == VisitRefusal.PAUSED) scope.launch { friends.refresh() }
    }

    internal companion object {
        /** Longer than the motion of the scene, and much shorter than [VisitRules.MAX_UNCONFIRMED]. */
        val CLOSING_LIMIT = 10.seconds
    }
}
