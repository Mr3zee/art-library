package io.github.mr3zee.artlibrary.client.records

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.toApi
import io.github.mr3zee.artlibrary.api.library.toDomain
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.books.NewItem
import io.github.mr3zee.artlibrary.client.books.Picture
import io.github.mr3zee.artlibrary.client.canPass
import io.github.mr3zee.artlibrary.client.items.faceOf
import io.github.mr3zee.artlibrary.client.items.toItemProblem
import io.github.mr3zee.artlibrary.client.library.BookcaseShape
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.item
import io.github.mr3zee.artlibrary.client.library.itemIds
import io.github.mr3zee.artlibrary.client.library.newBookFace
import io.github.mr3zee.artlibrary.client.library.trySave
import io.github.mr3zee.artlibrary.client.library.withTray
import io.github.mr3zee.artlibrary.client.toProblem
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.RecordLimits
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.sortTitle
import io.github.mr3zee.artlibrary.domain.validateGameCopy
import io.github.mr3zee.artlibrary.domain.validateSearchQuery
import io.github.mr3zee.artlibrary.domain.wingOf
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Instant
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * The card catalog of a room with films and series, or of the room with games. `CardCatalogViewModel` is the one of the books.
 *
 * The user searches for a title, or writes the card by hand. A saved card comes into the hand, and from there it goes on a shelf or on the cart. The
 * same card opens for an item in the room: to correct a record by hand, or to read one from an outside catalog.
 *
 * @param books stores the pictures, also for these records
 * @param wing the room. It isn't the one of the books.
 * @param pause the time between the last letter and the search
 */
class RecordCatalogViewModel(
    private val records: RecordsApi,
    private val books: BooksApi,
    private val store: LibraryStore,
    private val drafts: Drafts,
    wing: Wing,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val pause: Duration = 400.milliseconds,
) : ViewModel<RecordCatalogState>(kindsOf(wing).let { RecordCatalogState(kind = it.first(), kinds = it) }, dispatcher) {
    private val own: RecordDrafts get() = drafts.recordsOf(store)

    /** The search. A new one cancels the old one, so an old answer never shows. */
    private var work: Job? = null
    private var draftOwner = drafts.owner
    private val shape = BookcaseShape()

    /** The platforms that the user named in their games, or `null` before the first answer. */
    private var ownPlatforms: List<OwnPlatform>? = null

    init {
        update { it.copy(kind = own.kind ?: it.kind) }
    }

    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { update() } }
        scope.launch {
            drafts.changes.collect {
                if (draftOwner != drafts.owner) forgetAll()
                update()
            }
        }
    }

    /** The next reader must not see the cards of the last one. */
    private fun forgetAll() {
        draftOwner = drafts.owner
        work?.cancel()
        ownPlatforms = null
        mutableState.value = RecordCatalogState(kind = state.value.kinds.first(), kinds = state.value.kinds)
    }

    // The search.

    /** Chooses the kind for the search and for the next card. The text stays, and it is searched again. An open card keeps its kind. */
    fun chooseKind(kind: ItemKind) {
        if (kind !in state.value.kinds || kind == state.value.kind || isPlacing()) return
        own.kind = kind
        update { it.copy(kind = kind, sourceNote = null) }
        search(state.value.text, wait = false)
    }

    /** Writes on the index card. After a pause, a text of at least [MIN_SEARCH_LENGTH] characters brings the results. */
    fun type(text: String) {
        if (isPlacing()) return
        val isSame = text.trim() == own.text.trim()
        own.text = text
        if (isSame) update() else search(text, wait = true)
    }

    /** Looks through one drawer: without a text, the cards are the own records of the kind with these letters. `null` closes the drawer. */
    fun chooseLetters(letters: Letters?) {
        if (isPlacing()) return
        update { it.copy(letters = letters) }
    }

    /** Starts the search now, for example on Enter. It also repeats a search that failed. */
    fun submit() {
        if (!isPlacing()) search(own.text, wait = false)
    }

    private fun search(text: String, wait: Boolean) {
        work?.cancel()
        own.inHand = null
        val query = text.trim()
        val error = (validateSearchQuery(query) as? Validation.Invalid)?.takeIf { query.isNotEmpty() }
        update { it.cleared().copy(textProblem = error?.let { ClientMessages.itemTextTooLong(BookLimits.SEARCH_QUERY_MAX_LENGTH) }) }
        if (error != null || query.isEmpty() || wait && query.length < MIN_SEARCH_LENGTH) return
        work = scope.launch {
            if (wait) delay(pause)
            val kind = state.value.kind
            update { it.copy(isBusy = true) }
            try {
                val found = records.search(kind, query)
                currentCoroutineContext().ensureActive()
                val note = if (found.hasSource) null else byHandOnly(kind)
                update { it.copy(cards = found.records.map { record -> RecordResult(record, record.people, owned = null) }, sourceNote = note) }
                if (found.records.isEmpty()) fail(Problem(ProblemKind.NOT_FOUND, nothingFound(kind)))
            } catch (e: GatewayException) {
                currentCoroutineContext().ensureActive()
                fail(e.toProblem())
            }
            update { it.copy(isBusy = false) }
        }
    }

    private fun RecordCatalogState.cleared() = copy(isBusy = false, cards = emptyList(), offersManual = false, problem = null, textProblem = null)

    private fun fail(problem: Problem) = update { it.copy(problem = problem, offersManual = problem.kind in MANUAL_HELPS) }

    // The hand.

    /** Takes a card out of the search results. */
    fun choose(index: Int) {
        if (isPlacing()) return
        val card = state.value.cards.getOrNull(index)
            ?: return fail(Problem(ProblemKind.REJECTED, ClientMessages.catalogNoCard()))
        work?.cancel()
        takeOut(card.record)
        update { it.cleared() }
    }

    private fun takeOut(record: MediaRecord) {
        val editions = (record.details as? RecordDetails.Game)?.editions.orEmpty()
        // With one edition, there is no choice.
        own.inHand = recordInHand(record, editions.singleOrNull()?.let { GameCopy(it) }).copy(editions = editions)
    }

    private fun recordInHand(record: MediaRecord, copy: GameCopy?) = RecordInHand(
        record,
        record.newFace(copy),
        bookFace = if (record.kind == ItemKind.GAME) null else record.newBookFace(record.kind, shape),
        copy = copy,
    )

    /** Chooses the copy of the game in the hand, as the last step before the shelf. `null`: no copy yet. */
    fun chooseCopy(copy: GameCopy?) {
        val hand = state.value.inHand ?: return refuseHand()
        if (hand.isPlacing || hand.record.details !is RecordDetails.Game) return
        val valid = copy?.let {
            when (val checked = validateGameCopy(it.toDomain())) {
                is Validation.Valid -> checked.value.toApi()
                is Validation.Invalid -> {
                    own.inHand = hand.copy(problem = Problem(ProblemKind.REJECTED, ClientMessages.gameCopyWrong()))
                    return update()
                }
            }
        }
        own.inHand = recordInHand(hand.record, valid).copy(editions = hand.editions)
        update()
    }

    /** Puts what is in the hand on a shelf. @param index the position on the shelf, from 0. A position after the end means the end. */
    fun placeOnShelf(shelfId: String, index: Int = Int.MAX_VALUE) = place(ItemTarget(ItemPlace.OnShelf(shelfId), index))

    /** Puts it on the cart, which is the wishlist. */
    fun placeOnCart(index: Int = Int.MAX_VALUE) = place(ItemTarget(ItemPlace.Cart, index))

    private fun place(target: ItemTarget) {
        val hand = state.value.inHand ?: return refuseHand()
        // The state has the reason in both cases.
        if (hand.isPlacing || hand.owned != null) return
        own.inHand = hand.copy(isPlacing = true, problem = null)
        own.target = target
        update()
        drafts.scope.launch {
            val problem = add(hand, target.copy(index = target.index.coerceAtLeast(0)))
            if (problem == null) {
                own.text = ""
                own.lastPlaced = markPlaced(hand.record) ?: own.lastPlaced
            }
            own.inHand = if (problem == null) null else hand.copy(problem = problem)
            drafts.touch()
        }
    }

    /** Returns `null` when the room has the item. */
    private suspend fun add(hand: RecordInHand, target: ItemTarget): Problem? {
        val result = store.trySave(
            // The item has no ID until the server answers, so the user can't move it before.
            preview = { it },
            send = { library -> addItem(hand.record.id, library.withTray(target, hand.record.newBookFace(hand.record.kind, shape), shape), hand.copy).change },
            isSaved = { library -> library.items.any { it.recordId == hand.record.id } },
        ) ?: return null
        val problem = result.toItemProblem()
        val place = target.place
        val isShelfGone = place is ItemPlace.OnShelf && store.state.value.library?.shelves?.none { it.id == place.shelfId } == true
        return if (problem.kind == ProblemKind.NOT_FOUND && isShelfGone) problem.copy(message = ClientMessages.catalogShelfIsGone()) else problem
    }

    private fun markPlaced(record: MediaRecord): NewItem? {
        val library = store.state.value.library ?: return null
        val item = library.items.find { it.recordId == record.id } ?: return null
        val index = library.itemIds(item.place).orEmpty().indexOf(item.id)
        return NewItem(item.id, item.place, index, store.markPlaced(item.id).number)
    }

    private fun refuseHand() = fail(Problem(ProblemKind.REJECTED, ClientMessages.catalogNothingInHand()))

    private fun isPlacing(): Boolean = own.inHand?.isPlacing == true

    /** Puts it back into the drawer. */
    fun putAway() {
        if (isPlacing()) return
        own.inHand = null
        update()
    }

    // The problems.

    /** The save of the card, or else the way of the item in the hand. The search repeats with [submit]. */
    private fun canTryAgain(state: RecordCatalogState): Boolean = when {
        state.manual != null -> !state.manual.isSaving && state.manual.problem?.kind?.canPass == true
        else -> state.inHand?.owned == null && state.inHand?.problem?.kind?.canPass == true && own.target != null
    }

    /**
     * Saves the card again, or puts the item in the hand on the same place again. Without [RecordCatalogState.canTryAgain], it does nothing. A card or
     * an item that the server got the last time doesn't come twice.
     */
    fun tryAgain() {
        if (!state.value.canTryAgain) return
        if (state.value.manual != null) saveManual() else own.target?.let(::place)
    }

    /** Puts the problem of the last action away. The card and the item in the hand stay. */
    fun dismissProblem() {
        own.manualProblem = null
        own.inHand = own.inHand?.copy(problem = null)
        update { it.copy(problem = null) }
    }

    // The card by hand.

    /** Makes a film of a new card for a series, and the other way round. All texts stay, also the ones that the other kind doesn't have. */
    fun chooseCardKind(kind: ItemKind) {
        if (kind !in state.value.kinds || kind == ItemKind.GAME) return
        val input = own.manual?.takeIf { it.recordId == null && it.kind != ItemKind.GAME && !own.isSaving } ?: return
        own.kind = kind
        own.manual = input.copy(kind = kind)
        own.manualProblem = null
        update { it.copy(kind = kind, sourceNote = null) }
    }

    /** Opens a new card by hand for [RecordCatalogState.kind], or continues an unfinished one. A new card has the title from the index card. */
    fun writeByHand() {
        if (isPlacing()) return
        val open = own.manual
        if (open == null || open.isReadOnly || open.isBlank && open.recordId == null) {
            own.forgetManual()
            own.manual = RecordInput(state.value.kind, texts = mapOf(RecordField.TITLE to own.text.trim()))
        }
        showManual()
    }

    /**
     * Opens the card of an item in the room. The user can correct a record that they wrote by hand, and read another one. An unfinished card of
     * something else stays open, and it says so.
     */
    fun openCard(itemId: String) {
        if (isPlacing() || own.isSaving) return
        val library = store.state.value.library
        val item = library?.item(itemId)
        val record = library?.records?.find { it.id == item?.recordId }
        if (item == null || record == null) return fail(Problem(ProblemKind.NOT_FOUND, ClientMessages.itemChanged()))
        val open = own.manual
        if (open != null && !open.isReadOnly && !open.isBlank && open.recordId != record.id && !open.isUnchanged()) {
            showManual()
            own.manualProblem = Problem(ProblemKind.REJECTED, ClientMessages.catalogFinishCardFirst())
            return update()
        }
        if (open == null || open.recordId != record.id || open.isReadOnly) {
            own.forgetManual()
            own.manual = RecordInput.of(record, item.kind)
            own.cover = record.cover?.let(PosterState::Ready) ?: PosterState.None
        }
        showManual()
    }

    /** The user opened this card and changed nothing. */
    private fun RecordInput.isUnchanged(): Boolean {
        val record = store.state.value.library?.records?.find { it.id == recordId } ?: return false
        val saved = RecordInput.of(record, kind)
        val isSameCover = (own.cover as? PosterState.Ready)?.cover == record.cover && own.cover !is PosterState.Failed
        return isSameCover && copy(checked = saved.checked, showsAll = saved.showsAll, nextId = saved.nextId) == saved
    }

    private fun showManual() {
        work?.cancel()
        own.manualProblem = null
        own.inHand = null
        update { it.cleared() }
        if (own.manual?.kind == ItemKind.GAME && ownPlatforms == null) scope.launch {
            // Without them, the server still refuses a code that another platform has.
            val known = try {
                records.ownPlatforms()
            } catch (_: GatewayException) {
                return@launch
            }
            ownPlatforms = known
        }
    }

    fun typeField(field: RecordField, text: String) = changeManual { it.copy(texts = it.texts + (field to text)) }

    /** The user left a field, so the state can show a problem with it. */
    fun finishField(field: RecordField) = finish(field) { it.texts[field].isNullOrBlank() }

    /** The user left a season, a platform, or an addition. */
    fun finishRow(id: Int) = finish(id) { false }

    private fun finish(key: Any, isBlank: (RecordInput) -> Boolean) {
        // A field also loses the focus when the card closes after a save.
        val input = own.manual?.takeUnless { own.isSaving || it.isReadOnly } ?: return
        own.manual = input.copy(checked = if (isBlank(input)) input.checked - key else input.checked + key)
        update()
    }

    /** Adds the next season to a series. */
    fun addSeason() = addSeasons { it.withSeason() }

    /** Adds the specials, which are episodes outside of the seasons. */
    fun addSpecials() = addSeasons { if (0 in it.numbers()) it else it.withSeason(number = 0) }

    /**
     * Writes many rows at once, for example 10 seasons with 22 episodes each. A season that is on the card already keeps its values, and gets only the
     * number of episodes when it has none.
     */
    fun fillSeasons(count: Int, episodes: Int?) = addSeasons { input ->
        val text = episodes?.toString().orEmpty()
        val filled = input.copy(seasons = input.seasons.map { season ->
            val number = season.texts[SeasonField.NUMBER]?.trim()?.toIntOrNull()
            if (number in 1..count && season.texts[SeasonField.EPISODES].isNullOrBlank()) season.copy(texts = season.texts + (SeasonField.EPISODES to text)) else season
        })
        // One more than the limit is enough to show the problem.
        ((1..count.coerceAtMost(RecordLimits.MAX_SEASONS + 1)) - input.numbers().toSet()).fold(filled) { card, number -> card.withSeason(number, text) }
    }

    private fun addSeasons(add: (RecordInput) -> RecordInput): Unit = changeManual(ItemKind.SERIES) { input ->
        add(input).takeIf { it.seasons.size <= RecordLimits.MAX_SEASONS } ?: return refuseManual(ClientMessages.catalogSeasonLimit(RecordLimits.MAX_SEASONS))
    }

    fun typeSeason(id: Int, field: SeasonField, text: String) = changeManual(ItemKind.SERIES) { input ->
        input.copy(seasons = input.seasons.map { if (it.id == id) it.copy(texts = it.texts + (field to text)) else it })
    }

    fun removeSeason(id: Int) = changeManual(ItemKind.SERIES) { input -> input.copy(seasons = input.seasons.filter { it.id != id }) }

    /** Adds a platform to a game, with its usual case. */
    fun addEdition(platform: GamePlatform): Unit = changeManual(ItemKind.GAME) { input ->
        if (input.editions.size >= RecordLimits.MAX_GAME_EDITIONS) return refuseManual(ClientMessages.catalogEditionLimit(RecordLimits.MAX_GAME_EDITIONS))
        input.copy(editions = input.editions + EditionInput(input.nextId, platform, platform.usualCase), nextId = input.nextId + 1)
    }

    fun chooseCase(id: Int, case: GameCase) = changeManual(ItemKind.GAME) { input -> input.withEdition(id) { it.copy(case = case) } }

    /** Names a platform that the app doesn't know, and proposes its code. */
    fun typePlatformName(id: Int, text: String) = changeManual(ItemKind.GAME) { it.withPlatformName(id, text, ownPlatforms.orEmpty()) }

    /** @param text a blank text lets the app propose a code again */
    fun typePlatformCode(id: Int, text: String) = changeManual(ItemKind.GAME) { input ->
        val written = input.withEdition(id) { it.copy(code = text, isCodeWritten = text.isNotBlank()) }
        val name = written.editions.find { it.id == id }?.name.orEmpty()
        if (text.isBlank()) written.withPlatformName(id, name, ownPlatforms.orEmpty()) else written
    }

    fun removeEdition(id: Int) = changeManual(ItemKind.GAME) { input -> input.copy(editions = input.editions.filter { it.id != id }) }

    /** Adds an expansion or a DLC to a game. It isn't an item of its own. */
    fun addAddition(kind: GamePartKind): Unit = changeManual(ItemKind.GAME) { input ->
        if (input.additions.size >= RecordLimits.MAX_GAME_PARTS) return refuseManual(ClientMessages.catalogAdditionLimit(RecordLimits.MAX_GAME_PARTS))
        input.copy(additions = input.additions + AdditionInput(input.nextId, name = "", kind), nextId = input.nextId + 1)
    }

    fun typeAddition(id: Int, text: String) = changeManual(ItemKind.GAME) { input ->
        input.copy(additions = input.additions.map { if (it.id == id) it.copy(name = text) else it })
    }

    fun removeAddition(id: Int) = changeManual(ItemKind.GAME) { input -> input.copy(additions = input.additions.filter { it.id != id }) }

    /** Forgets the card and its picture. */
    fun cancelManual() {
        if (own.manual == null) return refuseCard(ClientMessages.catalogNoManual())
        if (own.isSaving) return
        own.forgetManual()
        update()
    }

    // The picture.

    /** Sends a poster, or the front of a box, for the open card. @param contentType for example `image/jpeg` */
    fun addCover(content: ByteArray, contentType: String) {
        editableManual() ?: return
        own.picture = null
        val refusal = when {
            content.isEmpty() -> ClientMessages.catalogCoverEmpty()
            contentType !in BookLimits.COVER_CONTENT_TYPES -> ClientMessages.catalogCoverNotAnImage()
            content.size > BookLimits.COVER_MAX_BYTES -> ClientMessages.catalogCoverTooLarge()
            else -> null
        }
        if (refusal != null) {
            own.cover = PosterState.Failed(refusal, canRetry = false)
            return update()
        }
        own.picture = Picture(content, contentType)
        own.cover = PosterState.None
        retryCover()
    }

    /** Sends the same picture again. */
    fun retryCover() {
        val picture = own.picture ?: return
        if (editableManual() == null || own.cover == PosterState.Uploading) return
        own.cover = PosterState.Uploading
        update()
        drafts.scope.launch {
            val result = try {
                PosterState.Ready(books.uploadCover(picture.content, picture.contentType))
            } catch (e: GatewayException) {
                e.toPosterFailure()
            }
            // The user can remove the picture or add another one while this one is on its way.
            if (own.picture !== picture) return@launch
            own.cover = result
            drafts.touch()
        }
    }

    fun removeCover() {
        editableManual() ?: return
        own.picture = null
        own.cover = PosterState.None
        update()
    }

    // The save.

    /** Saves the card. A new one comes into the hand, and a corrected one closes. It waits for a picture that is on its way. */
    fun saveManual() {
        val input = editableManual() ?: return
        if (input.toRequest(coverKey = null) == null) {
            own.manual = input.copy(showsAll = true)
            return update()
        }
        own.manualProblem = null
        own.isSaving = true
        update()
        drafts.scope.launch {
            drafts.changes.first { own.cover != PosterState.Uploading }
            save(input)
            own.isSaving = false
            drafts.touch()
        }
    }

    private suspend fun save(input: RecordInput) {
        val cover = own.cover
        // The user decides: send the picture again, or remove it.
        if (cover is PosterState.Failed) return
        val request = input.toRequest((cover as? PosterState.Ready)?.cover?.key) ?: return
        try {
            if (input.recordId != null) {
                val record = records.updateManual(input.recordId, request)
                currentCoroutineContext().ensureActive()
                own.forgetManual()
                store.replaceRecord(record)
            } else {
                val record = (if (own.isUnconfirmed) findSaved(input.kind, request) else null) ?: records.createManual(request)
                currentCoroutineContext().ensureActive()
                own.forgetManual()
                takeOut(record)
            }
            // The new platform has its code from now on.
            if (input.kind == ItemKind.GAME) ownPlatforms = null
        } catch (e: GatewayException) {
            currentCoroutineContext().ensureActive()
            own.isUnconfirmed = own.isUnconfirmed || e.isResultUnknown
            if (e.error?.code == ApiErrorCode.COVER_NOT_FOUND) {
                own.cover = PosterState.Failed(ClientMessages.catalogCoverLost(), canRetry = own.picture != null)
            } else own.manualProblem = e.toCatalogProblem()
        }
    }

    /** The answer to the last try was lost, so the server can have the card. A second one would show up twice in each search. */
    private suspend fun findSaved(kind: ItemKind, request: ManualRecordRequest): MediaRecord? =
        records.search(kind, request.title.take(BookLimits.SEARCH_QUERY_MAX_LENGTH), request.year, BookLimits.SEARCH_MAX_RESULTS).records.find { it.manual && it.toRequest() == request }

    private inline fun changeManual(kind: ItemKind? = null, change: (RecordInput) -> RecordInput) {
        val input = editableManual() ?: return
        if (kind != null && input.kind != kind) return
        own.manual = change(input)
        own.manualProblem = null
        update()
    }

    private fun editableManual(): RecordInput? {
        val input = own.manual
        when {
            input == null -> refuseCard(ClientMessages.catalogNoManual())
            input.isReadOnly -> refuseManual(ClientMessages.catalogReadOnly())
            // The state shows that the card is on its way.
            own.isSaving -> {}
            else -> return input
        }
        return null
    }

    private fun refuseCard(reason: Message) = update { it.copy(problem = Problem(ProblemKind.REJECTED, reason)) }

    private fun refuseManual(reason: Message) {
        own.manualProblem = Problem(ProblemKind.REJECTED, reason)
        update()
    }

    /** Changes the state and computes the parts that come from the library and from the drafts. */
    private fun update(change: (RecordCatalogState) -> RecordCatalogState = { it }) {
        val next = change(state.value)
        val library = store.state.value.library
        fun owned(record: MediaRecord) = library?.ownedItem(record.kind, record.id)
        val shown = next.copy(
            text = own.text,
            cards = if (own.text.isBlank()) library?.recordsOf(next).orEmpty() else next.cards.map { it.copy(owned = owned(it.record)) },
            manual = own.manual?.let { input -> input.toCard(own, itemId = input.recordId?.let { library?.ownedItem(input.kind, it)?.itemId }) },
            // The new item is in the library a moment before the hand is empty.
            inHand = own.inHand?.let { if (it.isPlacing) it else it.copy(owned = owned(it.record)) },
            lastPlaced = own.lastPlaced,
        )
        mutableState.value = shown.copy(canTryAgain = canTryAgain(shown))
    }

    /** The records in the open drawer, in the order of their titles. */
    private fun Library.recordsOf(state: RecordCatalogState): List<RecordResult> {
        val letters = state.letters ?: return emptyList()
        return records.filter { it.kind == state.kind }
            .map { it to sortTitle(it.title) }
            .filter { (_, title) -> letters.hasTitle(title) }
            .sortedWith(compareBy({ it.second }, { it.first.id }))
            .mapNotNull { (record) -> ownedItem(record.kind, record.id)?.let { RecordResult(record, record.people, it) } }
    }

    companion object {
        /** [submit] also searches for a shorter text. */
        const val MIN_SEARCH_LENGTH = 3
        private val MANUAL_HELPS = setOf(ProblemKind.NOT_FOUND, ProblemKind.UNAVAILABLE, ProblemKind.TOO_MANY_REQUESTS)

        private fun kindsOf(wing: Wing): List<ItemKind> {
            require(wing != Wing.BOOKS) { "CardCatalogViewModel is the catalog of the books." }
            return ItemKind.entries.filter { wingOf(it) == wing }
        }
    }
}

internal val MediaRecord.kind: ItemKind
    get() = when (details) {
        is RecordDetails.Film -> ItemKind.FILM
        is RecordDetails.Series -> ItemKind.SERIES
        is RecordDetails.Game -> ItemKind.GAME
    }

private fun MediaRecord.toRequest() = ManualRecordRequest(title, originalTitle, originalLanguage, year, cover?.key, details)

/** The face of something that isn't in the room yet. It looks the same after the user puts it on a shelf. */
private fun MediaRecord.newFace(copy: GameCopy?) =
    faceOf(LibraryItem(id, kind, recordId = id, place = ItemPlace.Cart, addedAt = Instant.DISTANT_PAST, edition = copy), this, cloth = null)

/** For the card by hand. */
private fun GatewayException.toCatalogProblem(): Problem = when (error?.code) {
    ApiErrorCode.TOO_MANY_REQUESTS -> Problem(ProblemKind.TOO_MANY_REQUESTS, ClientMessages.catalogTooManyCards())
    ApiErrorCode.PLATFORM_CODE_USED -> Problem(ProblemKind.REJECTED, ClientMessages.catalogPlatformCodeUsed())
    ApiErrorCode.FORBIDDEN -> Problem(ProblemKind.REJECTED, ClientMessages.catalogReadOnly())
    ApiErrorCode.NOT_FOUND -> Problem(ProblemKind.NOT_FOUND, ClientMessages.itemChanged())
    ApiErrorCode.BAD_REQUEST, ApiErrorCode.CONFLICT, ApiErrorCode.PAYLOAD_TOO_LARGE -> Problem(ProblemKind.REJECTED, ClientMessages.catalogRefused())
    else -> toProblem()
}

private fun GatewayException.toPosterFailure(): PosterState.Failed = when (error?.code) {
    ApiErrorCode.PAYLOAD_TOO_LARGE -> PosterState.Failed(ClientMessages.catalogCoverTooLarge(), canRetry = false)
    ApiErrorCode.INVALID_COVER, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE -> PosterState.Failed(ClientMessages.catalogCoverNotAnImage(), canRetry = false)
    ApiErrorCode.TOO_MANY_REQUESTS -> PosterState.Failed(ClientMessages.catalogCoverBusy(), canRetry = true)
    // The key of a picture comes from its bytes, so a second upload can't store it twice.
    else -> PosterState.Failed(ClientMessages.catalogCoverFailed(), canRetry = true)
}
