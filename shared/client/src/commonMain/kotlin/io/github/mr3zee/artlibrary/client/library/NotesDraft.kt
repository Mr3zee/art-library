package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.toMessage
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.validatePrivateNotes
import io.github.mr3zee.artlibrary.domain.valueOrNull

/**
 * @property startText the text at the start of the change
 * @property unconfirmed the text of the last try to save when its result is unknown
 */
internal data class NotesInput(
    val text: String,
    val startText: String = text,
    val unconfirmed: String? = null,
) {
    /** The text that the server compares with the [saved] one. Another text stays as a crossed-out line, because this form never showed it. */
    fun shown(saved: String?): String? = if (saved != null && saved == unconfirmed) saved else startText.ifEmpty { null }

    val isUntouched: Boolean get() = text == startText && unconfirmed == null

    /** The text as the server stores it. It is empty for blank notes, and `null` when the text isn't valid. */
    val validText: String? get() = validatePrivateNotes(text).valueOrNull()
}

/**
 * The private notes of a book while the user writes them.
 *
 * @property remaining the number of characters that are left, or `null` when there are more than [ReadDraft.REMAINING_FROM]. A text
 * that is too long has a negative number.
 * @property isSaving the text is on its way to the server, and the book already shows it
 */
data class NotesDraft(val text: String, val remaining: Int?, val problem: Message?, val isSaving: Boolean)

internal fun NotesInput.toDraft(isSaving: Boolean) = NotesDraft(
    text = text,
    remaining = (LibraryLimits.PRIVATE_NOTES_MAX_LENGTH - text.trim().length).takeIf { it <= ReadDraft.REMAINING_FROM },
    problem = (validatePrivateNotes(text) as? Validation.Invalid)?.toMessage(),
    isSaving = isSaving,
)
