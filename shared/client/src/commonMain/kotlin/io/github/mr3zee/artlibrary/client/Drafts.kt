package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.client.books.BookInHand
import io.github.mr3zee.artlibrary.client.books.CoverState
import io.github.mr3zee.artlibrary.client.books.ManualInput
import io.github.mr3zee.artlibrary.client.books.NewItem
import io.github.mr3zee.artlibrary.client.books.Picture
import io.github.mr3zee.artlibrary.client.items.CardDrafts
import io.github.mr3zee.artlibrary.client.library.LabelDraft
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.NotesInput
import io.github.mr3zee.artlibrary.client.library.ReadInput
import io.github.mr3zee.artlibrary.client.library.ReadKey
import io.github.mr3zee.artlibrary.client.library.StatusInput
import io.github.mr3zee.artlibrary.client.records.RecordDrafts
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The texts that the user wrote and didn't save, and the work that saves them. Both stay when the UI removes a view
 * model, for example when the session ends while the user writes a review. They don't stay when the user signs out or when
 * another account signs in.
 */
class Drafts(private val dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate) {
    /** The work of the current reader. */
    internal var scope = newScope()
        private set

    private val mutableChanges = MutableStateFlow(0)

    /** Changes when a view model must compute its state again. */
    internal val changes: StateFlow<Int> = mutableChanges.asStateFlow()

    /** Increases when the drafts go away. Then a view model also forgets the texts of its own state. */
    internal var owner = 0
        private set

    internal val reads = mutableMapOf<ReadKey, ReadInput>()

    /** The line that the user writes, by the ID of the book. */
    internal val openReads = mutableMapOf<String, ReadKey>()
    internal val savingReads = mutableSetOf<ReadKey>()

    /** The private notes that the user writes, by the ID of the book. */
    internal val notes = mutableMapOf<String, NotesInput>()
    internal val savingNotes = mutableSetOf<String>()
    internal var status: StatusInput? = null

    private val rooms = mutableMapOf<LibraryStore, RoomDrafts>()
    private val cards = mutableMapOf<LibraryStore, CardDrafts>()
    private val records = mutableMapOf<LibraryStore, RecordDrafts>()

    internal var catalogText = ""

    /** The ISBNs that the user wrote and didn't add yet. */
    internal var listText = ""
    internal var manual: ManualInput? = null
    internal var isManualSaving = false
    internal var manualProblem: Problem? = null
    internal var picture: Picture? = null
    internal var cover: CoverState = CoverState.None

    /** The edition of a saved card, while the user still puts another book into the room. */
    internal var finishedManual: BookEdition? = null
    internal var inHand: BookInHand? = null
    internal var lastPlaced: NewItem? = null

    /**
     * Each room has its own labels and its own problems. A room doesn't have the shelves of another one, so it would forget the label of that room, and
     * it can't show what went wrong there.
     */
    internal fun ofRoom(store: LibraryStore): RoomDrafts = rooms.getOrPut(store, ::RoomDrafts)

    /** The cards of the films, the series, and the games of one room. The books have [reads] and [notes]. */
    internal fun cardsOf(store: LibraryStore): CardDrafts = cards.getOrPut(store, ::CardDrafts)

    /** The catalog of one room with films and series, or with games. */
    internal fun recordsOf(store: LibraryStore): RecordDrafts = records.getOrPut(store, ::RecordDrafts)

    internal fun touch() {
        mutableChanges.value++
    }

    internal fun clear() {
        scope.cancel()
        scope = newScope()
        owner++
        reads.clear()
        openReads.clear()
        savingReads.clear()
        notes.clear()
        savingNotes.clear()
        status = null
        rooms.values.forEach(RoomDrafts::clear)
        cards.values.forEach(CardDrafts::clear)
        records.values.forEach(RecordDrafts::clear)
        catalogText = ""
        listText = ""
        forgetManual()
        isManualSaving = false
        finishedManual = null
        inHand = null
        lastPlaced = null
        touch()
    }

    internal fun forgetManual() {
        manual = null
        manualProblem = null
        picture = null
        cover = CoverState.None
    }

    private fun newScope() = CoroutineScope(SupervisorJob() + dispatcher)
}

/** The label that the user writes on in one room, and the failed actions of this room. */
internal class RoomDrafts {
    var label: LabelDraft? = null
    var labelAttempt: Attempt<String>? = null
    var shelvesProblem: Problem? = null
        set(value) {
            if (value != field) shelvesRetry = null
            field = value
        }

    /** Does the action of [shelvesProblem] again. Without it, a second try makes no sense. */
    var shelvesRetry: (() -> Unit)? = null
    var bookProblem: Problem? = null
        set(value) {
            if (value != field) bookRetry = null
            field = value
        }

    /** Does the action of [bookProblem] again. Without it, a second try makes no sense. */
    var bookRetry: (() -> Unit)? = null

    /** Why the new position of an item wasn't saved. */
    var turnProblem: Problem? = null
        set(value) {
            if (value != field) turnRetry = null
            field = value
        }

    /** Does the action of [turnProblem] again. Without it, a second try makes no sense. */
    var turnRetry: (() -> Unit)? = null

    /** The reason why the open book went away without an action of this reader. */
    var whyClosed: Message? = null

    fun clear() {
        label = null
        labelAttempt = null
        shelvesProblem = null
        bookProblem = null
        turnProblem = null
        whyClosed = null
    }
}

/**
 * A request that creates an object and has an unknown result. The next try must first look for a new object with the
 * values of the [request], because a second request creates a second object.
 *
 * @property oldIds the objects before the request
 */
internal data class Attempt<out Request>(val request: Request, val oldIds: Set<String>)
