@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.library

import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.library.NotesDraft
import io.github.mr3zee.artlibrary.client.library.ReadDraft
import io.github.mr3zee.artlibrary.client.library.StatusDraft
import io.github.mr3zee.artlibrary.client.library.StatusOption

/** See `ReadDraft` in `shared/client`. */
@JsExport
class EntryView internal constructor(draft: ReadDraft) {
    val isOpinion: Boolean = draft.isOpinion
    val readId: String? = draft.readId
    val date: String = draft.date
    val rating: RatingView? = draft.rating?.let(::RatingView)
    val review: String = draft.review
    val understoodDate: String? = draft.understoodDate
    val dateProblem: MessageView? = draft.dateProblem?.let(::MessageView)
    val reviewRemaining: Int? = draft.reviewRemaining
    val reviewProblem: MessageView? = draft.reviewProblem?.let(::MessageView)
    val isSaving: Boolean = draft.isSaving
}

/** See `NotesDraft` in `shared/client`. */
@JsExport
class NotesDraftView internal constructor(draft: NotesDraft) {
    val text: String = draft.text
    val remaining: Int? = draft.remaining
    val problem: MessageView? = draft.problem?.let(::MessageView)
    val isSaving: Boolean = draft.isSaving
}

/**
 * @property status the name of a built-in status for `setStatus`, or `null`
 * @property statusId the ID of a status of the user for `setCustomStatus`, or `null`
 * @property name the name of a built-in status, or `null` for a status of the user, which has [ownName]
 * @property color `#rrggbb`, or `null` for a built-in status
 */
@JsExport
class StatusOptionView internal constructor(option: StatusOption) {
    val status: String? = (option.status as? StatusRef.BuiltIn)?.status?.name
    val statusId: String? = (option.status as? StatusRef.Custom)?.statusId
    val name: MessageView? = option.name?.let(::MessageView)
    val ownName: String? = option.ownName
    val color: String? = option.color?.toString()
    val isSelected: Boolean = option.isSelected
    val bookCount: Int = option.bookCount
}

/** See `StatusDraft` in `shared/client`. */
@JsExport
class StatusDraftView internal constructor(draft: StatusDraft) {
    val statusId: String? = draft.statusId
    val name: String = draft.name
    val color: String = draft.color
    val nameProblem: MessageView? = draft.nameProblem?.let(::MessageView)
    val colorProblem: MessageView? = draft.colorProblem?.let(::MessageView)
    val isSaving: Boolean = draft.isSaving
}
