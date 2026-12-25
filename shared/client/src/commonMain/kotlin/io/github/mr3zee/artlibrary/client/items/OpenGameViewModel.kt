package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.api.library.copies
import io.github.mr3zee.artlibrary.api.library.shownMinutes
import io.github.mr3zee.artlibrary.api.library.toApi
import io.github.mr3zee.artlibrary.api.library.toDomain
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.GamePart
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.friends.SharingApi
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.item
import io.github.mr3zee.artlibrary.client.library.parsePlayTime
import io.github.mr3zee.artlibrary.client.library.playTimeText
import io.github.mr3zee.artlibrary.client.library.withTotalMinutes
import io.github.mr3zee.artlibrary.client.library.writePlayTime
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.ExperienceLimits
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.ValidationError
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.toWords
import io.github.mr3zee.artlibrary.domain.validateCopies
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * @property total the time on the card: the number that the user wrote, or else the sum of the plays (P-162). `null`: nobody wrote a time.
 * @property isOwnTotal the user wrote the total, so the plays don't change it
 * @property totalDraft the total that the user writes, or `null`
 * @property mainCopy the copy whose case is on the shelf, or `null`: the user didn't choose it yet
 * @property copies the other copies, in the order of their stamps
 * @property editions the forms in which the game came out, without the ones that the user has. The catalog can know none.
 * @property additions the expansions and the DLC of the game
 */
data class GameParts(
    val total: Message?,
    val isOwnTotal: Boolean,
    val totalDraft: TotalDraft?,
    val mainCopy: GameCopy?,
    val copies: List<GameCopy>,
    val editions: List<GameEdition>,
    val additions: List<GamePart>,
    val extents: List<ExtentOption> = extentOptions,
)

/** How much of the game a line can have. */
data class ExtentOption(val extent: PlayExtent, val name: Message)

private val extentOptions = PlayExtent.entries.map { ExtentOption(it, nameOf(it)) }

data class TotalDraft(val text: String, val problem: Message?, val isSaving: Boolean)

/** An open game: the card in its case with the plays, the total time, the copies, and the additions. */
class OpenGameViewModel(
    store: LibraryStore,
    drafts: Drafts,
    dateOrder: DateOrder,
    sharing: SharingApi,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    writeDate: (PartialDate) -> String = PartialDate::toWords,
) : OpenItemViewModel<GameParts>(ItemKind.GAME, store, drafts, dateOrder, sharing, dispatcher, writeDate) {
    override fun partsOf(library: Library, item: LibraryItem): GameParts {
        val details = library.records.find { it.id == item.recordId }?.details as? RecordDetails.Game
        val copies = item.gameCopies
        val owned = (copies + listOfNotNull(item.edition)).map { it.edition }.toSet()
        return GameParts(
            total = item.shownMinutes?.let(::playTimeText),
            isOwnTotal = item.ownTotalMinutes != null,
            totalDraft = cards.totals[item.id]?.toDraft(),
            mainCopy = item.edition,
            copies = copies,
            editions = details?.editions.orEmpty() - owned,
            additions = details?.parts.orEmpty(),
        )
    }

    /** @param extent how much of the game this play had. `null` removes the mark. */
    fun chooseExtent(extent: PlayExtent?) = setExtent(extent)

    /** @param text the hours of this play: `12`, `12.5`, or `12:30` */
    fun typeTime(text: String) = setTime(text)

    /** Starts to write the total time, or continues it. */
    fun openTotal() {
        val item = shelfItem() ?: return
        if (item.id !in cards.totals) cards.totals[item.id] = TotalInput(item.ownTotalMinutes?.let(::writePlayTime).orEmpty(), item.ownTotalMinutes)
        show(problem = null)
    }

    fun typeTotal(text: String) {
        val (item, input) = editableTotal() ?: return
        cards.totals[item.id] = input.copy(text = text)
        show()
    }

    fun cancelTotal() {
        val (item) = editableTotal() ?: return
        cards.totals -= item.id
        show(problem = null)
    }

    /** Saves the total time. A blank text removes the own total, and the total is the sum of the plays again. */
    fun saveTotal() {
        val (item, input) = editableTotal() ?: return
        val text = optionalText(input.text)
        // The draft already shows the problem of a text that isn't valid.
        val minutes = text?.let { parsePlayTime(it).valueOrNull() ?: return }
        if (minutes == item.ownTotalMinutes && store.state.value.current != null) return cancelTotal()
        sendTotal(item.id, input, minutes)
    }

    private fun sendTotal(itemId: String, input: TotalInput, minutes: Int?) {
        cards.totals[itemId] = input.copy(isSaving = true)
        show(problem = null)
        drafts.scope.launch {
            val problem = trySave(
                preview = { it.withTotalMinutes(itemId, minutes) },
                send = { setTotalMinutes(itemId, SetTotalMinutesRequest(minutes, shown = input.start)) },
                isSaved = { library -> library.item(itemId)?.let { it.ownTotalMinutes == minutes } == true },
            )
            if (problem == null) cards.totals -= itemId
            else {
                // The card shows the number of the other device now, so the next try can replace it.
                val start = if (problem.kind == ProblemKind.NOT_FOUND) library()?.item(itemId)?.ownTotalMinutes else input.start
                cards.totals[itemId] = input.copy(start = start)
            }
            finish(problem) { sendTotalAgain(itemId) }
        }
    }

    /** Saves the text of now: the user can have changed it after the failure. */
    private fun sendTotalAgain(itemId: String) {
        val now = cards.totals[itemId]?.takeIf { !it.isSaving } ?: return
        val text = optionalText(now.text)
        sendTotal(itemId, now, text?.let { parsePlayTime(it).valueOrNull() ?: return })
    }

    /** Adds a copy. The first one is the main copy. */
    fun addCopy(copy: GameCopy) {
        val item = itemOfAction() ?: return refuse()
        saveCopies(item, if (item.edition == null) item.copies.copy(edition = copy) else item.copies.copy(holdings = item.holdings + Holding.Game(copy)))
    }

    /**
     * Chooses the copy whose case is on the shelf. One of the other copies changes places with it. A new copy replaces it.
     *
     * @param copy `null`: the game has no case of its own, and the other copies stay
     */
    fun chooseMainCopy(copy: GameCopy?) {
        val item = itemOfAction() ?: return refuse()
        if (copy == item.edition) return
        val old = item.edition?.let(Holding::Game)
        val holdings = item.holdings.mapNotNull { if (copy != null && it == Holding.Game(copy)) old else it }
        saveCopies(item, Copies(copy, holdings))
    }

    /** Removes one of the copies beside the main one. */
    fun removeCopy(copy: GameCopy) {
        val item = itemOfAction() ?: return refuse()
        if (Holding.Game(copy) !in item.holdings) return refuse()
        saveCopies(item, item.copies.copy(holdings = item.holdings - Holding.Game(copy)))
    }

    private fun saveCopies(item: LibraryItem, copies: Copies) {
        when (val checked = validateCopies(copies.toDomain())) {
            is Validation.Valid -> changeCopies(item, checked.value.toApi())
            is Validation.Invalid -> refuse(
                when {
                    copies.holdings.size > ExperienceLimits.MAX_HOLDINGS -> ClientMessages.gameCopyLimit(ExperienceLimits.MAX_HOLDINGS)
                    checked.error == ValidationError.DUPLICATE && copies.hasTwice() -> ClientMessages.gameCopyTwice()
                    else -> ClientMessages.gameCopyWrong()
                },
            )
        }
    }

    private fun editableTotal(): Pair<LibraryItem, TotalInput>? {
        val item = itemOfAction()
        val input = item?.let { cards.totals[it.id] }
        when {
            item == null -> refuse()
            input == null -> refuse(ClientMessages.gameNoTotal())
            input.isSaving -> refuse(ClientMessages.itemStillSaving())
            else -> return item to input
        }
        return null
    }
}

private fun TotalInput.toDraft() = TotalDraft(
    text = text,
    problem = optionalText(text)?.let { (parsePlayTime(it) as? Validation.Invalid)?.let { invalid -> timeProblem(invalid.error) } },
    isSaving = isSaving,
)

internal val LibraryItem.gameCopies: List<GameCopy> get() = holdings.filterIsInstance<Holding.Game>().map { it.copy }

/** The code names an own platform, so the same code is the same copy. A wrong code is another problem. */
private fun Copies.hasTwice(): Boolean {
    val all = holdings.filterIsInstance<Holding.Game>().map { it.copy } + listOfNotNull(edition)
    return all.distinctBy { listOf(it.edition.platform, it.edition.case, it.edition.ownPlatform?.code?.trim()?.uppercase(), it.store) }.size < all.size
}
