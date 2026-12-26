package io.github.mr3zee.artlibrary.client.export

import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.client.GatewayException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** The copy of the user's data that this client has now. */
sealed interface StoredExport {
    data object None : StoredExport

    /** @property megabytes how much of the file arrived. Nobody knows the size of the complete file. */
    data class Running(val megabytes: Int = 0) : StoredExport

    /** @property name for the file on the device of the user */
    class Ready internal constructor(val name: String, internal val content: FileContent) : StoredExport

    class Failed(val error: GatewayException) : StoredExport
}

/**
 * Gets the copy and keeps it until the user puts it away. It works on when the user leaves the object that started it.
 *
 * The file has private notes. The end of the session drops it, so that the next user of the browser can't get it.
 *
 * All code runs on the main thread, as in a view model.
 */
class ExportStore(private val api: ExportApi, dispatcher: CoroutineDispatcher) {
    private val scope = CoroutineScope(SupervisorJob() + dispatcher)
    private val mutableState = MutableStateFlow<StoredExport>(StoredExport.None)
    val state: StateFlow<StoredExport> = mutableState.asStateFlow()
    private var job: Job? = null

    /** Does nothing while the store gets a copy. Drops the last one. */
    internal fun start(request: ExportRequest) {
        if (state.value is StoredExport.Running) return
        clear()
        mutableState.value = StoredExport.Running()
        job = scope.launch { get(request) }
    }

    /** Stops the call and drops the file. */
    internal fun clear() {
        job?.cancel()
        job = null
        (state.value as? StoredExport.Ready)?.content?.drop()
        mutableState.value = StoredExport.None
    }

    private suspend fun get(request: ExportRequest) {
        val content = newFileContent()
        var isUsed = false
        try {
            val name = api.export(request) { part ->
                content.add(part)
                mutableState.value = StoredExport.Running(megabytes = (content.size / MEGABYTE).toInt())
            }
            isUsed = true
            mutableState.value = StoredExport.Ready(name, content)
        } catch (e: GatewayException) {
            mutableState.value = StoredExport.Failed(e)
        } finally {
            if (!isUsed) content.drop()
        }
    }

    private companion object {
        const val MEGABYTE = 1_000_000
    }
}
