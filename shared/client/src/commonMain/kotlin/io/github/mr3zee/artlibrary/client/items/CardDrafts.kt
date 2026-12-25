package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.MessageProblem
import io.github.mr3zee.artlibrary.client.library.NotesInput
import io.github.mr3zee.artlibrary.client.library.ReadInput
import io.github.mr3zee.artlibrary.client.library.ReadKey
import io.github.mr3zee.artlibrary.client.library.StatusInput
import io.github.mr3zee.artlibrary.client.library.writePlayTime

/** @property season the card in the can of one season, or `null` for the card of the item */
internal data class CardKey(val itemId: String, val season: Int?)

internal val ReadKey.card: CardKey get() = CardKey(itemId, season)

/** The texts that the user writes on the cards of one room. They have the same rules as the texts of a book in `Drafts`. */
internal class CardDrafts {
    val lines = mutableMapOf<ReadKey, ReadInput>()

    /** The line that the user writes on each card. */
    val openLines = mutableMapOf<CardKey, ReadKey>()
    val savingLines = mutableSetOf<ReadKey>()
    val notes = mutableMapOf<CardKey, NotesInput>()
    val savingNotes = mutableSetOf<CardKey>()
    var status: StatusInput? = null

    /** The own totals of games, by the ID of the item. */
    val totals = mutableMapOf<String, TotalInput>()

    /** The season whose last episode the user punched, until they write its line. */
    var lastPunched: CardKey? = null
    var problem: MessageProblem? = null
        set(value) {
            if (value != field) retry = null
            field = value
        }

    /** Does the action of [problem] again. Without it, a second try makes no sense. */
    var retry: (() -> Unit)? = null

    /** The reason why the open item went away without an action of this user. */
    var whyClosed: Message? = null

    fun forget(key: ReadKey) {
        lines -= key
        if (openLines[key.card] == key) openLines -= key.card
    }

    fun clear() {
        lines.clear()
        openLines.clear()
        savingLines.clear()
        notes.clear()
        savingNotes.clear()
        status = null
        totals.clear()
        lastPunched = null
        problem = null
        whyClosed = null
    }

    /** One of the cards of the item has a text that isn't saved. */
    fun hasText(itemId: String): Boolean =
        openLines.any { (card, line) -> card.itemId == itemId && !lines.getValue(line).isUntouched } ||
            notes.any { (card, input) -> card.itemId == itemId && !input.isUntouched } ||
            totals[itemId]?.isUntouched == false
}

/** @property start the own total that the user saw at the start of the change */
internal data class TotalInput(val text: String, val start: Int?, val isSaving: Boolean = false) {
    val isUntouched: Boolean get() = text == start?.let(::writePlayTime).orEmpty()
}
