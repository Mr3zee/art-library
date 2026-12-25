package io.github.mr3zee.artlibrary.client.records

import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.MessageProblem
import io.github.mr3zee.artlibrary.client.books.NewItem
import io.github.mr3zee.artlibrary.client.books.Picture
import io.github.mr3zee.artlibrary.client.items.ItemFace
import io.github.mr3zee.artlibrary.client.library.BookFace
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ItemKind

/**
 * @property kind the kind that the search and a new card are about
 * @property kinds the kinds of the room, for example films and series
 * @property text the text on the index card
 * @property letters the drawer that the user looks through, or `null`. Without a text, [cards] are its records.
 * @property cards the search results, or the own records of [letters]
 * @property sourceNote says that the search knows only the own records, because the library has no outside catalog for the kind. `null` before the
 * first search, and when there is one.
 * @property offersManual the search has no result, so a card by hand makes sense. The user can always write one.
 * @property manual the open card by hand, or `null`
 * @property inHand what came out of the drawer, or `null`
 * @property canTryAgain [RecordCatalogViewModel.tryAgain] can do the failed action again
 */
data class RecordCatalogState(
    val kind: ItemKind,
    val kinds: List<ItemKind>,
    val text: String = "",
    val letters: Letters? = null,
    val textProblem: Message? = null,
    val isBusy: Boolean = false,
    val cards: List<RecordResult> = emptyList(),
    val sourceNote: Message? = null,
    val offersManual: Boolean = false,
    val manual: RecordCard? = null,
    val inHand: RecordInHand? = null,
    val lastPlaced: NewItem? = null,
    val problem: MessageProblem? = null,
    val canTryAgain: Boolean = false,
)

/**
 * The letters on a drawer, from A to Z. The first drawer also has the titles that sort before A, for example the ones with a digit, and the last
 * drawer has the ones that sort after Z, for example all titles in other scripts.
 */
data class Letters(val first: Char, val last: Char) {
    init {
        require(first in 'A'..'Z' && last in first..'Z') { "Wrong letters: $first to $last" }
    }

    /** @param title see `sortTitle` */
    fun hasTitle(title: String): Boolean {
        val letter = title.firstOrNull()?.uppercaseChar() ?: 'A'
        return letter.coerceIn('A', 'Z') in first..last
    }
}

/** @property owned the place of the item when the room has the record, or `null` */
data class RecordResult(val record: MediaRecord, val people: List<String>, val owned: OwnedItem?)

/** @property text the place in words */
data class OwnedItem(val itemId: String, val place: ItemPlace, val text: Message)

/**
 * @property face what the room shows for it. Its `itemId` is the ID of the record, because it isn't an item yet.
 * @property bookFace the same for the room of the films, which still draws its cans from a [BookFace], or `null` for a game
 * @property owned the room has it already, so the user can't add it
 * @property editions the forms of a game, for the choice of [copy]. Empty for the other kinds.
 * @property copy the copy of a game whose case goes on the shelf, or `null`: the user chose none
 */
data class RecordInHand(
    val record: MediaRecord,
    val face: ItemFace,
    val bookFace: BookFace? = null,
    val owned: OwnedItem? = null,
    val editions: List<GameEdition> = emptyList(),
    val copy: GameCopy? = null,
    val isPlacing: Boolean = false,
    val problem: MessageProblem? = null,
)

/**
 * The card that the user writes, corrects, or only reads.
 *
 * @property recordId the record of an open card from the room, or `null` for a new card
 * @property itemId the item in the room with this record, or `null`
 * @property isReadOnly the record comes from an outside catalog
 * @property fields the fields of the kind in the order of [RecordField]
 * @property people the names that the app reads in the field [RecordField.PEOPLE], and [publishers] in the other one
 * @property problem the reason why the last action failed
 */
data class RecordCard(
    val kind: ItemKind,
    val recordId: String?,
    val itemId: String?,
    val isReadOnly: Boolean,
    val fields: Map<RecordField, CardField>,
    val people: List<String>,
    val publishers: List<String>,
    val seasons: List<SeasonEntry>,
    val editions: List<EditionEntry>,
    val additions: List<AdditionEntry>,
    val cover: PosterState,
    val isSaving: Boolean,
    val problem: MessageProblem?,
)

/** @property problem `null` until the user leaves the field or tries to save */
data class CardField(val text: String, val problem: Message?)

/** @property id names the row for the actions */
data class SeasonEntry(val id: Int, val fields: Map<SeasonField, CardField>)

/** @property fields the name and the code of an own platform. Empty for a platform that the app knows, except for a problem with the name. */
data class EditionEntry(val id: Int, val platform: GamePlatform, val case: GameCase, val fields: Map<EditionField, CardField>)

data class AdditionEntry(val id: Int, val name: CardField, val kind: GamePartKind)

/** The picture on the card: a poster, or the front of a box. */
sealed interface PosterState {
    data object None : PosterState
    data object Uploading : PosterState
    data class Ready(val cover: RecordCover) : PosterState

    /** @property canRetry the same picture can work later */
    data class Failed(val problem: Message, val canRetry: Boolean) : PosterState
}

/** What the user wrote in the catalog of one room. It stays when the drawer closes. */
internal class RecordDrafts {
    var text = ""
    var kind: ItemKind? = null
    var manual: RecordInput? = null
    var isSaving = false

    /** The last try to save a new card had an unknown result. */
    var isUnconfirmed = false
    var manualProblem: MessageProblem? = null
    var picture: Picture? = null
    var cover: PosterState = PosterState.None
    var inHand: RecordInHand? = null

    /** The place of the last try with [inHand]. */
    var target: ItemTarget? = null
    var lastPlaced: NewItem? = null

    fun forgetManual() {
        manual = null
        manualProblem = null
        isUnconfirmed = false
        picture = null
        cover = PosterState.None
    }

    fun clear() {
        text = ""
        kind = null
        forgetManual()
        isSaving = false
        inHand = null
        target = null
        lastPlaced = null
    }
}

internal fun RecordInput.toCard(drafts: RecordDrafts, itemId: String?): RecordCard {
    fun shown(key: Any, problem: Message?) = problem.takeIf { showsAll || key in checked }
    val fieldProblems = fieldProblems()
    val seasonProblems = seasonProblems()
    val editionProblems = editionProblems()
    val additionProblems = additionProblems()
    return RecordCard(
        kind = kind,
        recordId = recordId,
        itemId = itemId,
        isReadOnly = isReadOnly,
        fields = recordFieldsOf(kind).associateWith { CardField(texts[it].orEmpty(), shown(it, fieldProblems[it])) },
        people = names(RecordField.PEOPLE),
        publishers = names(RecordField.PUBLISHERS),
        seasons = seasons.takeIf { kind == ItemKind.SERIES }.orEmpty().map { season ->
            SeasonEntry(season.id, SeasonField.entries.associateWith { CardField(season.texts[it].orEmpty(), shown(season.id, seasonProblems[season.id]?.get(it))) })
        },
        editions = editions.map { edition ->
            val problems = editionProblems[edition.id].orEmpty()
            val fields = mapOf(EditionField.NAME to edition.name, EditionField.CODE to edition.code)
                .mapValues { (field, text) -> CardField(text, shown(edition.id, problems[field])) }
            EditionEntry(edition.id, edition.platform, edition.case, fields.filterValues { edition.platform == GamePlatform.OTHER || it.problem != null })
        },
        additions = additions.map { AdditionEntry(it.id, CardField(it.name, shown(it.id, additionProblems[it.id])), it.kind) },
        cover = drafts.cover,
        isSaving = drafts.isSaving,
        problem = drafts.manualProblem,
    )
}

internal fun Library.ownedItem(kind: ItemKind, recordId: String): OwnedItem? {
    val item = (items + crate.map { it.item }).find { it.recordId == recordId } ?: return null
    val text = when (val place = item.place) {
        ItemPlace.Crate -> inCrate(kind)
        ItemPlace.Cart -> onCart(kind)
        is ItemPlace.OnShelf -> onShelf(kind, shelves.find { it.id == place.shelfId }?.name.orEmpty())
    }
    return OwnedItem(item.id, item.place, text)
}

private fun onShelf(kind: ItemKind, name: String): Message = when (kind) {
    ItemKind.FILM -> ClientMessages.catalogOnShelfFilm(name)
    ItemKind.SERIES -> ClientMessages.catalogOnShelfSeries(name)
    ItemKind.GAME -> ClientMessages.catalogOnShelfGame(name)
    ItemKind.BOOK -> noBook()
}

private fun onCart(kind: ItemKind): Message = when (kind) {
    ItemKind.FILM -> ClientMessages.catalogOnCartFilm()
    ItemKind.SERIES -> ClientMessages.catalogOnCartSeries()
    ItemKind.GAME -> ClientMessages.catalogOnCartGame()
    ItemKind.BOOK -> noBook()
}

private fun inCrate(kind: ItemKind): Message = when (kind) {
    ItemKind.FILM -> ClientMessages.catalogInCrateFilm()
    ItemKind.SERIES -> ClientMessages.catalogInCrateSeries()
    ItemKind.GAME -> ClientMessages.catalogInCrateGame()
    ItemKind.BOOK -> noBook()
}

internal fun nothingFound(kind: ItemKind): Message = when (kind) {
    ItemKind.FILM -> ClientMessages.catalogNothingFoundFilm()
    ItemKind.SERIES -> ClientMessages.catalogNothingFoundSeries()
    ItemKind.GAME -> ClientMessages.catalogNothingFoundGame()
    ItemKind.BOOK -> noBook()
}

internal fun byHandOnly(kind: ItemKind): Message = when (kind) {
    ItemKind.FILM -> ClientMessages.catalogByHandOnlyFilm()
    ItemKind.SERIES -> ClientMessages.catalogByHandOnlySeries()
    ItemKind.GAME -> ClientMessages.catalogByHandOnlyGame()
    ItemKind.BOOK -> noBook()
}

private fun noBook(): Nothing = error("CardCatalogViewModel is the catalog of the books.")
