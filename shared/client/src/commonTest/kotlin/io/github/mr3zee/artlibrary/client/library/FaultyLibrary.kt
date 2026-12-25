package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.client.GatewayException
import kotlinx.coroutines.CompletableDeferred

/** Counts the calls to [api]. A test can stop and break them. */
internal class FaultyLibrary(private val api: LibraryApi) : LibraryApi by api {
    var loads = 0
    val changes = mutableListOf<String>()

    /** The next load fails with this error. */
    var loadError: GatewayException? = null

    /** The next change is saved, but its response is this error. */
    var lostResponse: GatewayException? = null

    private var refusal: GatewayException? = null

    /** The next change isn't sent. */
    fun failNext(error: GatewayException) {
        refusal = error
    }

    /** Each change waits for it. */
    var gate = CompletableDeferred(Unit)

    fun closeGate() {
        gate = CompletableDeferred()
    }

    /** Each load waits for it. */
    var loadGate = CompletableDeferred(Unit)

    /** How many of the [loads] had a library in the answer. */
    var answers = 0
    val knownTags = mutableListOf<String?>()

    override suspend fun loadLibrary(known: String?): TaggedLibrary? {
        loads++
        knownTags += known
        loadGate.await()
        loadError?.let {
            loadError = null
            throw it
        }
        return api.loadLibrary(known).also { if (it != null) answers++ }
    }

    override suspend fun moveItem(itemId: String, target: ItemTarget): LibraryChange =
        change("move $itemId") { api.moveItem(itemId, target) }

    override suspend fun putInCrate(itemId: String, expectedCrateIds: List<String>): LibraryChange =
        change("put $itemId after $expectedCrateIds") { api.putInCrate(itemId, expectedCrateIds) }

    override suspend fun emptyCrate(itemIds: List<String>): LibraryChange = change("empty $itemIds") { api.emptyCrate(itemIds) }

    override suspend fun reorderShelf(shelfId: String, itemIds: List<String>): LibraryChange =
        change("reorder $shelfId") { api.reorderShelf(shelfId, itemIds) }

    private suspend fun change(name: String, send: suspend () -> LibraryChange): LibraryChange {
        changes += name
        gate.await()
        refusal?.let {
            refusal = null
            throw it
        }
        val change = send()
        lostResponse?.let {
            lostResponse = null
            throw it
        }
        return change
    }
}
