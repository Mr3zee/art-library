package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class KeptThingsViewModelTest {
    private val server = InMemoryGateway()

    /** The calls of the model. A test that calls [server] directly is another device. */
    private val api = FaultyGateway(server)
    private val store = LibraryStore(api.library)

    private fun test(kind: KeptKind, block: suspend TestScope.(KeptThingsViewModel) -> Unit) = runTest {
        KeptThingsViewModel(store, kind, UnconfinedTestDispatcher(testScheduler)).apply { subscribe {} }.use {
            store.load()
            block(it)
        }
    }

    private suspend fun saved() = server.library.getLibrary()

    /** Another device removes the first shelf. Returns the ID of its label. */
    private suspend fun removeShelf(): String {
        val library = saved()
        server.library.deleteShelf(library.shelves[0].id, library.shelves[1].id, library.oldShelves.map { it.id })
        store.refresh()
        return saved().oldShelves.last().id
    }

    private suspend fun cutStatus(name: String = "Gift"): String {
        val status = server.library.createCustomStatus(CustomStatusRequest(name, "#112233")).statusId
        server.library.setStatus(saved().shelves[0].itemIds[0], StatusRef.Custom(status))
        server.library.deleteCustomStatus(status, BuiltInStatus.FINISHED, saved().cutStatuses.map { it.id })
        store.refresh()
        return saved().cutStatuses.last().id
    }

    private fun Library.content() = copy(revision = 0, items = items.sortedBy { it.id }, editions = editions.sortedBy { it.id })

    @Test
    fun aLabelComesBackAtOnce() = test(KeptKind.OLD_SHELVES) { model ->
        val before = saved()
        val label = removeShelf()
        assertEquals(KeptThing(label, "Other worlds", color = null, bookCount = 12, isSaved = true), model.state.value.things.single())
        val gate = api.stop("restoreShelf")
        model.bringBack(label)
        val preview = store.state.value.library!!
        assertEquals(before.shelves.map { it.name to it.itemIds }, preview.shelves.map { it.name to it.itemIds })
        assertEquals(emptyList(), model.state.value.things)
        gate.complete(Unit)
        assertEquals(saved().content(), preview.content())
        assertNull(model.state.value.notice)
    }

    @Test
    fun aLabelGoesToAnotherPlaceWithoutTheBooksThatMoved() = test(KeptKind.OLD_SHELVES) { model ->
        val moved = saved().run { shelves[0].itemIds.first { id -> items.single { it.id == id }.reads.isEmpty() } }
        val label = removeShelf()
        server.library.moveItem(moved, ItemTarget(ItemPlace.Cart, 0)).let { store.refresh() }
        assertEquals(11, model.state.value.things.single().bookCount)
        model.bringBack(label, index = 2)
        assertEquals(listOf("Classics", "Ideas", "Other worlds"), saved().shelves.map { it.name })
        assertEquals(11, saved().shelves[2].itemIds.size)
    }

    /** The label of a shelf that the server still removes is on the ring already, but the user can't use it. */
    @Test
    fun aLabelWaitsForTheServer() = test(KeptKind.OLD_SHELVES) { model ->
        val (first, second) = saved().shelves
        val gate = api.stop("deleteShelf")
        launch(UnconfinedTestDispatcher(testScheduler)) {
            store.change({ it.withoutShelf(first.id, second.id) }) { deleteShelf(first.id, second.id) }
        }
        val label = model.state.value.things.single()
        assertEquals(false, label.isSaved)
        model.loosen(label.id)
        model.bringBack(label.id)
        assertNull(model.state.value.looseId)
        assertEquals(0, api.count("restoreShelf"))
        gate.complete(Unit)
        assertTrue(model.state.value.things.single().isSaved)
    }

    @Test
    fun throwingAwayHasTwoSteps() = test(KeptKind.OLD_SHELVES) { model ->
        val label = removeShelf()
        model.tearOff(label)
        assertEquals(0, api.count("deleteOldShelf"))
        model.loosen(label)
        assertEquals(label, model.state.value.looseId)
        model.fasten()
        model.tearOff(label)
        assertEquals(0, api.count("deleteOldShelf"))

        model.loosen(label)
        val gate = api.stop("deleteOldShelf")
        model.tearOff(label)
        assertEquals(label, model.state.value.tearingId)
        assertEquals(1, model.state.value.things.size)
        gate.complete(Unit)
        assertNull(model.state.value.tearingId)
        assertEquals(TornThing(label, number = 1), model.state.value.lastTorn)
        assertEquals(emptyList(), model.state.value.things)
        assertEquals(emptyList(), saved().oldShelves)
    }

    /** The first step was about a label that is gone, so the second one does nothing. */
    @Test
    fun aChangeElsewhereEndsTheFirstStep() = test(KeptKind.OLD_SHELVES) { model ->
        val label = removeShelf()
        model.loosen(label)
        server.library.deleteOldShelf(label, listOf(label))
        store.refresh()
        assertNull(model.state.value.looseId)
        assertEquals(KeptNotice.ChangedElsewhere, model.state.value.notice)
        model.tearOff(label)
        assertEquals(0, api.count("deleteOldShelf"))
        model.dismissNotice()
        assertNull(model.state.value.notice)
    }

    @Test
    fun aRefusedTearShowsTheThingsOfNow() = test(KeptKind.OLD_SHELVES) { model ->
        val label = removeShelf()
        model.loosen(label)
        val library = saved()
        // This device doesn't know the second label yet.
        server.library.deleteShelf(library.shelves[0].id, library.shelves[1].id, listOf(label))
        model.tearOff(label)
        assertEquals(KeptNotice.ChangedElsewhere, model.state.value.notice)
        assertNull(model.state.value.lastTorn)
        assertEquals(2, saved().oldShelves.size)
        assertEquals(2, model.state.value.things.size)
    }

    @Test
    fun aLostAnswerIsNeverSentAgain() = test(KeptKind.OLD_SHELVES) { model ->
        val label = removeShelf()
        model.loosen(label)
        api.lose("deleteOldShelf")
        model.tearOff(label)
        assertEquals(1, api.count("deleteOldShelf"))
        assertEquals(TornThing(label, number = 1), model.state.value.lastTorn)
        assertNull(model.state.value.notice)

        val next = removeShelf()
        model.loosen(next)
        api.reject("deleteOldShelf", noConnection)
        model.tearOff(next)
        assertIs<KeptNotice.NotSaved>(model.state.value.notice)
        assertEquals(1, model.state.value.lastTorn?.number)
        assertEquals(next, model.state.value.things.single().id)
    }

    @Test
    fun aFailedReturnCanBeTriedAgain() = test(KeptKind.OLD_SHELVES) { model ->
        val label = removeShelf()
        api.reject("restoreShelf", noConnection)
        model.bringBack(label)
        assertTrue(assertIs<KeptNotice.NotSaved>(model.state.value.notice).canTryAgain)
        model.tryAgain()
        assertNull(model.state.value.notice)
        assertEquals("Other worlds", saved().shelves[0].name)

        // Nothing brings a torn label back, so each try needs its own two presses.
        val next = removeShelf()
        model.loosen(next)
        api.reject("deleteOldShelf", noConnection)
        model.tearOff(next)
        assertFalse(assertIs<KeptNotice.NotSaved>(model.state.value.notice).canTryAgain)
        model.tryAgain()
        assertEquals(1, api.count("deleteOldShelf"))
    }

    @Test
    fun aRibbonIsSewnOn() = test(KeptKind.CUT_STATUSES) { model ->
        val cut = cutStatus()
        assertEquals(KeptThing(cut, "Gift", "#112233", bookCount = 1, isSaved = true), model.state.value.things.single())
        model.bringBack(cut)
        assertEquals("Gift", saved().customStatuses.single { it.id == cut }.name)
        assertEquals(StatusRef.Custom(cut), saved().items.single { it.id == saved().shelves[0].itemIds[0] }.status)
        assertEquals(emptyList(), model.state.value.things)
    }

    @Test
    fun aRibbonNeedsSpaceToComeBack() = test(KeptKind.CUT_STATUSES) { model ->
        val cut = cutStatus()
        repeat(LibraryLimits.MAX_CUSTOM_STATUSES - saved().customStatuses.size) {
            server.library.createCustomStatus(CustomStatusRequest("S$it", "#112233"))
        }
        store.refresh()
        model.bringBack(cut)
        assertEquals(KeptNotice.NoSpaceForReturn, model.state.value.notice)
        assertEquals(cut, model.state.value.things.single().id)
        api.reject("deleteCutStatus", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        model.loosen(cut)
        assertNull(model.state.value.notice)
        model.tearOff(cut)
        assertIs<KeptNotice.NotSaved>(model.state.value.notice)
        model.loosen(cut)
        model.tearOff(cut)
        assertEquals(emptyList(), saved().cutStatuses)
    }

    @Test
    fun tellsThatThereIsNoSpaceForMore() = test(KeptKind.CUT_STATUSES) { model ->
        repeat(LibraryLimits.MAX_CUT_STATUSES) {
            assertEquals(false, model.state.value.isFull)
            cutStatus("S$it")
        }
        assertTrue(model.state.value.isFull)
    }

    @Test
    fun theNextReaderSeesNothing() = test(KeptKind.OLD_SHELVES) { model ->
        model.loosen(removeShelf())
        store.clear()
        assertEquals(KeptThingsState(), model.state.value)
    }
}
