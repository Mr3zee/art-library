package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.wingOf
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher

/** One room of the demo reader, with a new item in the hand. */
@OptIn(ExperimentalCoroutinesApi::class)
internal class ItemRoom(
    private val scope: TestScope,
    val kind: ItemKind,
    val server: InMemoryGateway = InMemoryGateway(openWings = Wing.entries.toSet()),
) {
    private val dispatcher = UnconfinedTestDispatcher(scope.testScheduler)
    val api = FaultyGateway(server)

    /** Without the faults, as another device. */
    val other: LibraryApi = server.library(wingOf(kind))
    val store = LibraryStore(api.library(wingOf(kind)))
    val drafts = Drafts(dispatcher)
    lateinit var itemId: String

    fun film() = OpenFilmViewModel(store, drafts, DateOrder.DAY_FIRST, server.sharing, dispatcher).apply { subscribe {} }
    fun series() = OpenSeriesViewModel(store, drafts, DateOrder.DAY_FIRST, server.sharing, dispatcher).apply { subscribe {} }
    fun game() = OpenGameViewModel(store, drafts, DateOrder.DAY_FIRST, server.sharing, dispatcher).apply { subscribe {} }

    fun model(): OpenItemViewModel<*> = when (kind) {
        ItemKind.FILM -> film()
        ItemKind.SERIES -> series()
        ItemKind.GAME -> game()
        ItemKind.BOOK -> error("OpenBookViewModel has its own tests.")
    }

    /** Puts a new record by hand into the room. */
    suspend fun add(details: RecordDetails, onCart: Boolean = false) {
        val record = server.records.createManual(ManualRecordRequest("Moth Lantern", year = 1998, details = details))
        val place = if (onCart) ItemPlace.Cart else ItemPlace.OnShelf(other.getLibrary().shelves.first().id)
        itemId = other.addItem(record.id, ItemTarget(place, 0)).itemId
        store.refresh()
    }

    suspend fun saved(): LibraryItem = other.getLibrary().items.single { it.id == itemId }
}

internal fun emptyDetails(kind: ItemKind): RecordDetails = when (kind) {
    ItemKind.FILM -> RecordDetails.Film()
    ItemKind.SERIES -> RecordDetails.Series()
    ItemKind.GAME -> RecordDetails.Game()
    ItemKind.BOOK -> error("A book has no record.")
}

internal val newKinds = ItemKind.entries - ItemKind.BOOK
