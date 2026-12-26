@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.export

import io.github.mr3zee.artlibrary.client.export.BlobContent
import io.github.mr3zee.artlibrary.client.export.ExportState
import io.github.mr3zee.artlibrary.client.export.ExportViewModel
import io.github.mr3zee.artlibrary.client.export.StoredExport
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageProblemView
import io.github.mr3zee.artlibrary.client.js.toViewSource

@JsExport
@JsName("createExportViewModel")
fun createJsExportViewModel(gateway: JsGateway): JsExportViewModel = JsExportViewModel(ExportViewModel(gateway.session.export))

/** The copy of everything that the user has. It also runs on, and stays ready, while no view model shows it. The end of the session drops it. */
@JsExport
@JsName("ExportViewModel")
class JsExportViewModel internal constructor(private val model: ExportViewModel) : JsViewModel<ExportView>(model.toViewSource(::ExportView)) {
    /** Changes only the next copy. */
    fun setPrivateNotes(included: Boolean) {
        model.setPrivateNotes(included)
    }

    /** Does nothing while a copy runs. It replaces the last copy. */
    fun start() {
        model.start()
    }

    /** Stops a copy that runs, and drops the last file or the last problem. */
    fun putAway() {
        model.putAway()
    }
}

/**
 * @property withPrivateNotes the tick for the next copy
 * @property isRunning the client gets the copy now
 * @property megabytes how much arrived. The server doesn't know the size of the complete file.
 * @property file the copy that is ready, or `null`
 * @property problem why the last copy failed, or `null`
 */
@JsExport
class ExportView internal constructor(state: ExportState) {
    val withPrivateNotes: Boolean = state.withPrivateNotes
    val isRunning: Boolean = state.export is StoredExport.Running
    val megabytes: Int = (state.export as? StoredExport.Running)?.megabytes ?: 0
    val file: ExportFileView? = (state.export as? StoredExport.Ready)?.let(::ExportFileView)
    val problem: MessageProblemView? = state.problem?.let(::MessageProblemView)
}

/**
 * @property name for the attribute `download` of a link
 * @property address for `href`. It works until the view has no file or another one.
 * @property bytes the size
 */
@JsExport
class ExportFileView internal constructor(export: StoredExport.Ready) {
    val name: String = export.name
    val address: String = (export.content as BlobContent).address()
    val bytes: Double = export.content.size.toDouble()
}
