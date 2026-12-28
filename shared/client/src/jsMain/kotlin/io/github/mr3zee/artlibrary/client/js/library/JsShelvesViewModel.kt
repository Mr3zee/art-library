@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.library

import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.ProblemView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.library.LabelDraft
import io.github.mr3zee.artlibrary.client.library.ShelfLabel
import io.github.mr3zee.artlibrary.client.library.ShelvesState
import io.github.mr3zee.artlibrary.client.library.ShelvesViewModel

@JsExport
@JsName("createShelvesViewModel")
fun createJsShelvesViewModel(gateway: JsGateway): JsShelvesViewModel =
    JsShelvesViewModel(ShelvesViewModel(gateway.library, gateway.session.drafts))

/** See `ShelvesViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("ShelvesViewModel")
class JsShelvesViewModel internal constructor(private val model: ShelvesViewModel) :
    JsViewModel<ShelvesView>(model.toViewSource(::ShelvesView)) {
    fun editLabel(shelfId: String) {
        model.editLabel(shelfId)
    }

    fun addShelf(index: Int = Int.MAX_VALUE) {
        model.addShelf(index)
    }

    fun typeLabel(text: String) {
        model.typeLabel(text)
    }

    fun commitLabel() {
        model.commitLabel()
    }

    fun cancelLabel() {
        model.cancelLabel()
    }

    fun moveShelf(shelfId: String, index: Int) {
        model.moveShelf(shelfId, index)
    }

    fun removeShelf(shelfId: String, moveBooksTo: String? = null) {
        model.removeShelf(shelfId, moveBooksTo)
    }

    fun dismissProblem() {
        model.dismissProblem()
    }

    fun tryAgain() {
        model.tryAgain()
    }
}

@JsExport
class ShelvesView internal constructor(state: ShelvesState) {
    val labels: Array<ShelfLabelView> = state.labels.map(::ShelfLabelView).toTypedArray()
    val draft: LabelDraftView? = state.draft?.let(::LabelDraftView)
    val problem: ProblemView? = state.problem?.let(::ProblemView)
    val canTryAgain: Boolean = state.canTryAgain
}

/** See `ShelfLabel` in `shared/client`. */
@JsExport
class ShelfLabelView internal constructor(label: ShelfLabel) {
    val shelfId: String = label.shelfId
    val name: String = label.name
    val bookCount: Int = label.bookCount
    val needsTarget: Boolean = label.needsTarget
    val needsRingSpace: Boolean = label.needsRingSpace
    val keepReason: MessageView? = label.keepReason?.let(::MessageView)
}

/** See `LabelDraft` in `shared/client`. */
@JsExport
class LabelDraftView internal constructor(draft: LabelDraft) {
    val shelfId: String? = draft.shelfId
    val index: Int = draft.index
    val text: String = draft.text
    val problem: MessageView? = draft.problem?.let(::MessageView)
    val isSaving: Boolean = draft.isSaving
}
