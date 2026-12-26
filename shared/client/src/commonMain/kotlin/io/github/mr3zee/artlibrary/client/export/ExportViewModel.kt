package io.github.mr3zee.artlibrary.client.export

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.MessageProblem
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.toMessageProblem
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** @property withPrivateNotes the tick on the label (P-147). It doesn't change a copy that runs or is ready. */
data class ExportState(val withPrivateNotes: Boolean = true, val export: StoredExport = StoredExport.None) {
    val problem: MessageProblem? get() = (export as? StoredExport.Failed)?.error?.toExportProblem()
}

/** "A copy of your library": the user starts it, waits, and takes the file. */
class ExportViewModel(
    private val store: ExportStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<ExportState>(ExportState(), dispatcher) {
    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { mutableState.value = state.value.copy(export = it) } }
    }

    fun setPrivateNotes(included: Boolean) {
        mutableState.value = state.value.copy(withPrivateNotes = included)
    }

    /** Does nothing while a copy runs. It replaces the last copy. */
    fun start() = store.start(ExportRequest(state.value.withPrivateNotes))

    /** Stops a copy that runs, and drops the last file or the last problem. */
    fun putAway() = store.clear()
}

private fun GatewayException.toExportProblem(): MessageProblem {
    val problem = toMessageProblem()
    return when (error?.code) {
        ApiErrorCode.TOO_MANY_REQUESTS -> problem.copy(message = ClientMessages.exportPause())
        ApiErrorCode.EXPORT_TOO_LARGE -> problem.copy(message = ClientMessages.exportTooLarge())
        else -> problem
    }
}
