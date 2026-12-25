@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.library

import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.ProblemView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.library.KeptKind
import io.github.mr3zee.artlibrary.client.library.KeptNotice
import io.github.mr3zee.artlibrary.client.library.KeptThing
import io.github.mr3zee.artlibrary.client.library.KeptThingsState
import io.github.mr3zee.artlibrary.client.library.KeptThingsViewModel
import io.github.mr3zee.artlibrary.client.library.TornThing

/** The labels of removed shelves on the ring. */
@JsExport
@JsName("createOldShelvesViewModel")
fun createJsOldShelvesViewModel(gateway: JsGateway): JsKeptThingsViewModel =
    JsKeptThingsViewModel(KeptThingsViewModel(gateway.library, KeptKind.OLD_SHELVES))

/** The cut ribbons of own statuses. */
@JsExport
@JsName("createCutRibbonsViewModel")
fun createJsCutRibbonsViewModel(gateway: JsGateway): JsKeptThingsViewModel =
    JsKeptThingsViewModel(KeptThingsViewModel(gateway.library, KeptKind.CUT_STATUSES))

/** See `KeptThingsViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("KeptThingsViewModel")
class JsKeptThingsViewModel internal constructor(private val model: KeptThingsViewModel) :
    JsViewModel<KeptThingsView>(model.toViewSource(::KeptThingsView)) {
    /** @param index the position of a shelf in the bookcase, or `null` for its old place */
    fun bringBack(id: String, index: Int? = null) {
        model.bringBack(id, index)
    }

    /** The first step before [tearOff]. */
    fun loosen(id: String) {
        model.loosen(id)
    }

    fun fasten() {
        model.fasten()
    }

    fun tearOff(id: String) {
        model.tearOff(id)
    }

    fun dismissNotice() {
        model.dismissNotice()
    }

    fun tryAgain() {
        model.tryAgain()
    }
}

/** See `KeptThingsState` in `shared/client`. */
@JsExport
class KeptThingsView internal constructor(state: KeptThingsState) {
    val things: Array<KeptThingView> = state.things.map(::KeptThingView).toTypedArray()
    val isFull: Boolean = state.isFull
    val looseId: String? = state.looseId
    val tearingId: String? = state.tearingId
    val lastTorn: TornThingView? = state.lastTorn?.let(::TornThingView)
    val notice: KeptNoticeView? = state.notice?.let(::KeptNoticeView)
}

/** See `KeptThing` in `shared/client`. */
@JsExport
class KeptThingView internal constructor(thing: KeptThing) {
    val id: String = thing.id
    val name: String = thing.name
    val color: String? = thing.color
    val bookCount: Int = thing.bookCount
    val isSaved: Boolean = thing.isSaved
}

/** @property number is different for each thing */
@JsExport
class TornThingView internal constructor(torn: TornThing) {
    val id: String = torn.id
    val number: Int = torn.number
}

/**
 * @property kind `CHANGED_ELSEWHERE`, `NO_SPACE_FOR_RETURN`, or `NOT_SAVED`
 * @property problem the reason of `NOT_SAVED`, or `null`
 * @property canTryAgain `tryAgain` can bring the thing back now
 */
@JsExport
class KeptNoticeView internal constructor(notice: KeptNotice) {
    val kind: String = when (notice) {
        KeptNotice.ChangedElsewhere -> "CHANGED_ELSEWHERE"
        KeptNotice.NoSpaceForReturn -> "NO_SPACE_FOR_RETURN"
        is KeptNotice.NotSaved -> "NOT_SAVED"
    }
    val problem: ProblemView? = (notice as? KeptNotice.NotSaved)?.problem?.let(::ProblemView)
    val canTryAgain: Boolean = (notice as? KeptNotice.NotSaved)?.canTryAgain == true
}
