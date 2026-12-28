package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookBatch
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.coversOfTheDay
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.memory.generatedIsbn
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.client.suite.TestClock
import io.github.mr3zee.artlibrary.client.unreadable
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.CatalogText
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.RecordLimits
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

private const val MATILDA = "9780142410370"
private const val ULYSSES = "9780141182803"
private const val DRACULA = "9780141439846"
private const val DUNE = "9780441172719"
private const val UNKNOWN = "9780306406157"

@OptIn(ExperimentalCoroutinesApi::class)
class CardCatalogViewModelTest {
    private val server = InMemoryGateway()
    private val api = FaultyGateway(server)
    private lateinit var drafts: Drafts
    private val png = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)

    private inner class Room(scope: TestScope, api: FaultyGateway = this@CardCatalogViewModelTest.api) {
        private val dispatcher = UnconfinedTestDispatcher(scope.testScheduler)

        init {
            if (!::drafts.isInitialized) drafts = Drafts(dispatcher)
        }

        val store = LibraryStore(api.library)
        val model = CardCatalogViewModel(api.books, store, drafts, DateOrder.DAY_FIRST, dispatcher, pause = 300.milliseconds)
        val state get() = model.state.value
        val titles get() = state.cards.map { it.candidate.title }

        fun find(text: String) {
            model.type(text)
            model.submit()
        }
    }

    private suspend fun TestScope.room() = Room(this).apply {
        model.subscribe {}
        store.load()
    }

    private fun TestScope.pass(milliseconds: Int) {
        advanceTimeBy(milliseconds.milliseconds)
        runCurrent()
    }

    private suspend fun library() = server.library.getLibrary()

    private suspend fun shelfId(index: Int = 0) = library().shelves[index].id

    @Test
    fun searchesAfterAPause() = runTest {
        val room = room()
        for (text in listOf("rob", "roald", "roald d", "roald dahl")) {
            room.model.type(text)
            pass(200)
        }
        assertEquals(0, api.count("search"))
        assertFalse(room.state.isBusy)
        val gate = api.stop("search")
        pass(100)
        assertTrue(room.state.isBusy)
        gate.complete(Unit)
        assertFalse(room.state.isBusy)
        assertEquals(setOf("Fantastic Mr. Fox", "Matilda"), room.titles.toSet())
        assertEquals(1, api.count("search"))
        // The same query doesn't need another search.
        room.model.type("roald dahl ")
        pass(1000)
        assertEquals(1, api.count("search"))
        assertEquals("roald dahl ", room.state.text)
        assertEquals(2, room.titles.size)
    }

    @Test
    fun aShortTextNeedsEnter() = runTest {
        val room = room()
        room.model.type("ma")
        pass(1000)
        assertEquals(0, api.count("search"))
        room.model.submit()
        assertTrue("Matilda" in room.titles)
    }

    @Test
    fun anOldAnswerNeverShows() = runTest {
        for (ignores in listOf(false, true)) {
            api.ignoresCancellation = ignores
            val room = room()
            val gate = api.stop("search")
            room.find("matilda")
            room.model.type("ulysses")
            assertFalse(room.state.isBusy)
            pass(300)
            gate.complete(Unit)
            runCurrent()
            assertEquals(listOf("Ulysses"), room.titles)
            assertFalse(room.state.isBusy)

            val lookup = api.stop("lookup")
            room.find(MATILDA)
            room.model.type("")
            lookup.complete(Unit)
            runCurrent()
            assertNull(room.state.inHand)
            assertFalse(room.state.isBusy)
        }
    }

    @Test
    fun anOldFailureNeverShows() = runTest {
        api.ignoresCancellation = true
        val room = room()
        val gate = api.stop("search")
        api.reject("search", noConnection)
        room.find("matilda")
        room.model.type("dracula")
        gate.complete(Unit)
        assertNull(room.state.problem)
        pass(300)
        assertEquals(listOf("Dracula"), room.titles)
    }

    @Test
    fun anIsbnBringsItsBook() = runTest {
        val room = room()
        room.model.type("0-14-241037-6")
        room.model.type("0-14-241037-3")
        val meaning = assertIs<CatalogText.Isbn>(room.state.meaning)
        assertEquals(MATILDA to true, meaning.isbn.value to meaning.isConverted)
        assertNull(room.state.inHand)
        pass(300)
        assertEquals("Matilda", room.state.inHand?.face?.title)
        assertNull(room.state.inHand?.owned)
        room.model.putAway()
        assertNull(room.state.inHand)
    }

    @Test
    fun aWrongIsbnSendsNothing() = runTest {
        val room = room()
        room.model.type("9780142410371")
        assertIs<CatalogText.WrongIsbn>(room.state.meaning)
        room.model.submit()
        pass(1000)
        room.model.type(" ")
        room.model.submit()
        assertEquals(listOf("getLibrary"), api.calls)
        assertFalse(room.state.isBusy)
    }

    @Test
    fun showsWhereTheBookIs() = runTest {
        val room = room()
        room.find(DUNE)
        assertEquals(ClientMessages.catalogOnShelfBook("Other worlds"), room.state.inHand?.owned?.message)
        room.model.placeOnCart()
        assertEquals(0, api.count("addItem"))
        room.find("dune")
        val dune = room.state.cards.first { it.candidate.isbn13 == DUNE }
        assertEquals(ItemPlace.OnShelf(shelfId()), dune.owned?.place)
        val onCart = library().let { library -> library.editions.first { e -> library.items.any { it.recordId == e.id && it.place == ItemPlace.Cart } } }
        room.find(onCart.isbn13!!)
        assertEquals(ClientMessages.catalogOnCartBook(), room.state.inHand?.owned?.message)

        // A book in the crate isn't in the library, but the user can take it back with its card.
        val id = dune.owned!!.itemId
        server.library.putInCrate(id, emptyList())
        room.store.refresh()
        room.find(DUNE)
        assertEquals(OwnedBook(id, ItemPlace.Crate, ClientMessages.catalogInCrateBook()), room.state.inHand?.owned)
        room.model.placeOnCart()
        assertEquals(0, api.count("addItem"))
        room.model.addList(DUNE, ItemPlace.Cart)
        assertEquals(LineState.OWNED to ClientMessages.catalogInCrateBook(), room.state.list!!.lines.single().let { it.state to it.note })
    }

    /** Another device added the book and put it into the crate, so it isn't at the place that the user chose. */
    @Test
    fun aBookThatIsInTheCrateIsNotPlaced() = runTest {
        val room = room()
        room.find(MATILDA)
        val added = server.library.addItem(room.state.inHand!!.edition.id, ItemTarget(ItemPlace.Cart, 0)).itemId
        server.library.putInCrate(added, emptyList())
        api.reject("addItem", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        room.model.placeOnShelf(shelfId())
        assertEquals(OwnedBook(added, ItemPlace.Crate, ClientMessages.catalogInCrateBook()), room.state.inHand?.owned)
        assertNull(room.store.state.value.lastPlaced)
    }

    @Test
    fun choosesAResultAndPutsItOnAShelf() = runTest {
        val room = room()
        room.find("ulysses")
        room.model.choose(5)
        room.model.choose(0)
        assertEquals("Ulysses", room.state.inHand?.edition?.title)
        assertEquals(emptyList(), room.state.cards)
        val gate = api.stop("addItem")
        room.model.placeOnShelf(shelfId(), 2)
        assertTrue(room.state.inHand!!.isPlacing)
        room.model.placeOnCart()
        room.model.putAway()
        room.model.type("x")
        room.model.submit()
        gate.complete(Unit)
        val item = library().items.last()
        assertEquals(item.id, library().shelves[0].itemIds[2])
        assertEquals(StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED), item.status)
        assertEquals(NewItem(item.id, item.place, index = 2, number = 1), room.state.lastPlaced)
        assertNull(room.state.inHand)
        assertEquals("", room.state.text)
        assertEquals(library().shelves, room.store.state.value.library?.shelves)
        assertEquals(1, api.count("addItem"))

        room.find(MATILDA)
        room.model.placeOnCart()
        assertEquals(2, room.state.lastPlaced?.number)
        assertEquals(library().cart.last(), room.state.lastPlaced?.itemId)
        assertEquals(room.state.lastPlaced?.itemId, room.store.state.value.lastPlaced?.itemId)
    }

    @Test
    fun aFailedImportKeepsTheCards() = runTest {
        val room = room()
        room.find("ulysses")
        api.reject("importBook", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        room.model.choose(0)
        assertEquals(listOf("Ulysses"), room.titles)
        assertEquals(ProblemKind.UNAVAILABLE, room.state.problem?.kind)
        room.model.choose(0)
        assertNotNull(room.state.inHand)
        assertNull(room.state.problem)
    }

    @Test
    fun showsTheReasonForNoResult() = runTest {
        val room = room()
        room.find("no such book")
        assertEquals(ClientMessages.catalogNothingFoundBook(), room.state.problem?.message)
        assertTrue(room.state.offersManual)
        room.find(UNKNOWN)
        assertEquals(ProblemKind.NOT_FOUND to ClientMessages.catalogBookIsbnNotFound(), room.state.problem?.let { it.kind to it.message })
        assertTrue(room.state.offersManual)

        val cases = listOf(
            apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE) to ProblemKind.UNAVAILABLE,
            apiError(504, ApiErrorCode.SERVICE_UNAVAILABLE) to ProblemKind.UNAVAILABLE,
            apiError(429, ApiErrorCode.TOO_MANY_REQUESTS) to ProblemKind.TOO_MANY_REQUESTS,
            noConnection to ProblemKind.NO_CONNECTION,
            unreadable to ProblemKind.REJECTED,
            apiError(401, ApiErrorCode.UNAUTHENTICATED) to ProblemKind.SIGNED_OUT,
        )
        for ((error, kind) in cases) {
            api.reject("lookup", error)
            room.find(MATILDA)
            assertEquals(kind, room.state.problem?.kind)
            assertEquals(kind == ProblemKind.UNAVAILABLE || kind == ProblemKind.TOO_MANY_REQUESTS, room.state.offersManual)
            room.model.submit()
            assertNull(room.state.problem)
            assertNotNull(room.state.inHand)
        }
    }

    @Test
    fun keepsTheBookInTheHandAfterAFailure() = runTest {
        val room = room()
        room.find(MATILDA)
        api.reject("addItem", noConnection)
        room.model.placeOnCart()
        assertEquals(ProblemKind.UNCONFIRMED, room.state.inHand?.problem?.kind)
        assertFalse(room.state.inHand!!.isPlacing)
        api.lose("addItem", unreadable)
        room.model.placeOnCart()
        assertNull(room.state.inHand)
        assertEquals(library().cart.last(), room.state.lastPlaced?.itemId)

        room.find(ULYSSES)
        val empty = server.library.createShelf("Gone", 0).shelfId
        room.store.refresh()
        server.library.deleteShelf(empty)
        room.model.placeOnShelf(empty)
        assertEquals(ClientMessages.catalogShelfIsGone(), room.state.inHand?.problem?.message)
        room.model.placeOnShelf(shelfId())
        assertNull(room.state.inHand)
    }

    @Test
    fun aBookThatAnotherDeviceAddedHasItsPlace() = runTest {
        val room = room()
        room.find(MATILDA)
        server.library.addItem(room.state.inHand!!.edition.id, ItemTarget(ItemPlace.Cart, 0))
        room.model.placeOnShelf(shelfId())
        assertEquals(ClientMessages.catalogOnCartBook(), room.state.inHand?.owned?.message)
        assertEquals(1, library().items.count { it.recordId == room.state.inHand?.edition?.id })
    }

    @Test
    fun writesACardByHand() = runTest {
        val room = room()
        room.find(UNKNOWN)
        room.model.writeByHand()
        assertEquals(mapOf(ManualField.ISBN to UNKNOWN), room.state.manual?.texts)
        room.model.saveManual()
        assertEquals(setOf(ManualField.TITLE), room.state.manual?.problems?.keys)
        val texts = mapOf(
            ManualField.TITLE to " My book ",
            ManualField.AUTHORS to "Ann Lee; Le Guin, Ursula K.; Martin Luther King, Jr.\nEve",
            ManualField.PUBLISHER to "Home",
            ManualField.PUBLISH_DATE to "March 2015",
            ManualField.PAGE_COUNT to "120",
            ManualField.LANGUAGE to "EN",
            ManualField.HEIGHT to "210",
            ManualField.WIDTH to "140",
            ManualField.THICKNESS to "",
        )
        room.model.typeManual(ManualField.PUBLISH_DATE, "3/4/2015")
        assertEquals("3 April 2015", room.state.manual?.understoodDate)
        for ((field, text) in texts) room.model.typeManual(field, text)
        assertEquals(emptyMap(), room.state.manual?.problems)
        assertEquals(listOf("Ann Lee", "Le Guin, Ursula K.", "Martin Luther King, Jr.", "Eve"), room.state.manual?.understoodAuthors)
        assertEquals("March 2015", room.state.manual?.understoodDate)
        room.model.saveManual()
        assertNull(room.state.manual)
        val edition = room.state.inHand!!.edition
        assertEquals("My book", edition.title)
        assertEquals(listOf("Ann Lee", "Le Guin, Ursula K.", "Martin Luther King, Jr.", "Eve"), edition.authors)
        assertEquals("2015-03", edition.publishDate)
        assertEquals(listOf(120, 210, 140, null), listOf(edition.pageCount, edition.heightMm, edition.widthMm, edition.thicknessMm))
        assertEquals("en" to UNKNOWN, edition.language to edition.isbn13)
        room.model.placeOnShelf(shelfId())
        assertEquals(edition.id, library().items.last().recordId)
    }

    @Test
    fun correctsABookThatTheUserWroteByHand() = runTest {
        val room = room()
        room.model.type("A title")
        room.model.writeByHand()
        room.model.typeManual(ManualField.AUTHORS, "Lee, Ann;")
        room.model.typeManual(ManualField.PUBLISH_DATE, "March 2015")
        room.model.addCover(png, "image/png")
        assertNull(room.state.manual?.editionId)
        room.model.saveManual()
        val edition = checkNotNull(room.state.inHand).edition
        room.model.placeOnShelf(shelfId())
        val itemId = library().items.single { it.recordId == edition.id }.id

        // Without a change, the edition stays as it is.
        room.model.correctManual(itemId)
        assertEquals(edition.id to itemId, room.state.manual?.run { editionId to this.itemId })
        room.model.saveManual()
        assertEquals(edition, library().editions.single { it.id == edition.id })

        room.model.correctManual(itemId)
        room.model.typeManual(ManualField.LANGUAGE, "en")
        room.model.typeManual(ManualField.THICKNESS, "31")
        room.model.typeManual(ManualField.TITLE, "")
        room.model.saveManual()
        assertEquals(setOf(ManualField.TITLE), room.state.manual?.problems?.keys)
        room.model.typeManual(ManualField.TITLE, "A better title")
        api.reject("updateManual", noConnection)
        room.model.saveManual()
        assertNotNull(room.state.manual?.problem)
        room.model.saveManual()
        assertNull(room.state.manual)
        assertNull(room.state.inHand)
        val corrected = edition.copy(title = "A better title", language = "en", thicknessMm = 31)
        assertEquals(corrected, library().editions.single { it.id == edition.id })
        assertEquals(corrected, room.store.state.value.library?.editions?.single { it.id == edition.id })
        assertEquals(1, api.count("createManual"))

        // An unfinished card stays.
        room.model.type("Half a card")
        room.model.writeByHand()
        room.model.correctManual(itemId)
        assertEquals(ClientMessages.catalogBookFinishCardFirst() to null, room.state.manual?.problem?.message to room.state.manual?.editionId)
        room.model.cancelManual()
        // Nobody corrects an edition from a source.
        val found = library().run { items.first { item -> editions.any { it.id == item.recordId && it.source != BookSource.MANUAL } } }
        room.model.correctManual(found.id)
        assertNull(room.state.manual)
    }

    @Test
    fun checksTheFieldsOfTheCard() = runTest {
        val room = room()
        room.model.type("A title")
        room.model.writeByHand()
        assertEquals("A title", room.state.manual?.texts?.get(ManualField.TITLE))
        val wrong = mapOf(
            ManualField.TITLE to "a".repeat(501),
            ManualField.SUBTITLE to "a".repeat(501),
            ManualField.AUTHORS to "a".repeat(201),
            ManualField.PUBLISHER to "a".repeat(201),
            ManualField.PUBLISH_DATE to "3/4/15",
            ManualField.PAGE_COUNT to "many",
            ManualField.LANGUAGE to "English",
            ManualField.ISBN to "123",
            ManualField.HEIGHT to "0",
            ManualField.WIDTH to "2001",
            ManualField.THICKNESS to "1.5",
        )
        for ((field, text) in wrong) {
            room.model.typeManual(field, text)
            assertNull(room.state.manual?.problems?.get(field))
            room.model.finishManual(field)
            assertNotNull(room.state.manual?.problems?.get(field), field.name)
        }
        room.model.saveManual()
        assertEquals(0, api.count("createManual"))
        room.model.cancelManual()
        assertNull(room.state.manual)
    }

    @Test
    fun checksThePictureBeforeTheUpload() = runTest {
        val room = room()
        fun failure() = (room.state.manual?.cover as? CoverState.Failed)?.message
        room.model.addCover(ByteArray(0), "image/png")
        assertEquals(ClientMessages.catalogCoverEmpty(), failure())
        room.model.addCover(ByteArray(BookLimits.COVER_MAX_BYTES + 1), "image/png")
        assertEquals(ClientMessages.catalogCoverTooLarge(max = 2, size = 3), failure())
        room.model.addCover(png, "image/gif")
        assertEquals(ClientMessages.catalogCoverNotAnImage(), failure())
        room.model.retryCover()
        assertEquals(0, api.count("uploadCover"))
        room.model.removeCover()
        assertEquals(CoverState.None, room.state.manual?.cover)
        room.model.addCover(byteArrayOf(1, 2, 3), "image/png")
        assertEquals(ClientMessages.catalogCoverNotReadable(), failure())
    }

    @Test
    fun mapsTheErrorsOfTheUpload() = runTest {
        val room = room()
        room.model.writeByHand()
        val cases = listOf(
            apiError(413, ApiErrorCode.PAYLOAD_TOO_LARGE) to (ClientMessages.catalogCoverTooLarge(max = 2, size = 1) to false),
            apiError(415, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE) to (ClientMessages.catalogCoverNotAnImage() to false),
            apiError(429, ApiErrorCode.TOO_MANY_REQUESTS) to (ClientMessages.catalogCoverBusy() to true),
            noConnection to (ClientMessages.catalogCoverFailed() to true),
            coversOfTheDay to (ClientMessages.catalogTooManyCovers(500) to true),
        )
        for ((error, expected) in cases) {
            api.reject("uploadCover", error)
            room.model.addCover(png, "image/png")
            val failed = assertIs<CoverState.Failed>(room.state.manual?.cover)
            assertEquals(expected, failed.message to failed.canRetry)
        }
        room.model.retryCover()
        assertIs<CoverState.Ready>(room.state.manual?.cover)
    }

    @Test
    fun theCardWaitsForItsPicture() = runTest {
        val room = room()
        room.model.type("A title")
        room.model.writeByHand()
        val gate = api.stop("uploadCover")
        room.model.addCover(png, "image/png")
        assertEquals(CoverState.Uploading, room.state.manual?.cover)
        room.model.saveManual()
        assertTrue(room.state.manual!!.isSaving)
        room.model.typeManual(ManualField.TITLE, "x")
        room.model.cancelManual()
        room.model.saveManual()
        assertEquals(0, api.count("createManual"))
        gate.complete(Unit)
        assertNotNull(room.state.inHand?.edition?.cover)
        assertEquals(1, api.count("createManual"))
    }

    @Test
    fun theLimitOfTheDayHasItsOwnSentence() = runTest {
        val room = room()
        repeat(RecordLimits.MAX_NEW_RECORDS_PER_DAY) { server.books.createManual(ManualBookRequest("Many")) }
        room.model.type("One more")
        room.model.writeByHand()
        room.model.saveManual()
        assertEquals(ClientMessages.catalogTooManyCards(RecordLimits.MAX_NEW_RECORDS_PER_DAY), room.state.manual?.problem?.message)
        assertEquals("One more", room.state.manual?.texts?.get(ManualField.TITLE))

        api.reject("createManual", apiError(429, ApiErrorCode.TOO_MANY_REQUESTS))
        room.model.saveManual()
        assertEquals(ClientMessages.problemPause(), room.state.manual?.problem?.message)
    }

    @Test
    fun keepsTheCardAfterAFailure() = runTest {
        val room = room()
        room.model.type("A title")
        room.model.writeByHand()
        api.reject("uploadCover", noConnection)
        val gate = api.stop("uploadCover")
        room.model.addCover(png, "image/png")
        room.model.saveManual()
        gate.complete(Unit)
        assertFalse(room.state.manual!!.isSaving)
        assertEquals(0, api.count("createManual"))
        room.model.retryCover()
        for (error in listOf(noConnection, apiError(400, ApiErrorCode.BAD_REQUEST), apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))) {
            api.reject("createManual", error)
            room.model.saveManual()
            assertNotNull(room.state.manual?.problem)
            assertFalse(room.state.manual!!.isSaving)
        }
        api.reject("createManual", apiError(409, ApiErrorCode.COVER_NOT_FOUND))
        room.model.saveManual()
        assertEquals(ClientMessages.catalogCoverLost(), (room.state.manual?.cover as? CoverState.Failed)?.message)
        assertNull(room.state.manual?.problem)
        room.model.retryCover()
        room.model.saveManual()
        assertNotNull(room.state.inHand)
    }

    @Test
    fun theCardStaysForANewViewModel() = runTest {
        val room = room()
        room.model.type("A title")
        room.model.writeByHand()
        room.model.typeManual(ManualField.PUBLISHER, "Home")
        room.model.addCover(png, "image/png")
        room.model.close()
        val next = Room(this)
        assertIs<CoverState.Ready>(next.state.manual?.cover)
        assertEquals("A title", next.state.text)
        assertEquals("Home", next.state.manual?.texts?.get(ManualField.PUBLISHER))
        assertEquals(0, api.count("search"))
    }

    private fun Room.states() = state.list?.lines?.map { it.state }

    @Test
    fun addsAListOneBookAtATime() = runTest {
        val room = room()
        val gate = api.stop("startBatch")
        room.model.addList("$MATILDA\n\n $DUNE \nnot an isbn\n9780142410371\n$UNKNOWN\n$ULYSSES\n$MATILDA", ItemPlace.OnShelf(shelfId(2)))
        assertEquals(
            listOf(LineState.WAITING, LineState.OWNED, LineState.FAILED, LineState.FAILED, LineState.WAITING, LineState.WAITING, LineState.WAITING),
            room.states(),
        )
        room.model.addList("1", ItemPlace.Cart)
        room.model.forgetList()
        gate.complete(Unit)
        pass(2_000)
        val list = room.state.list!!
        assertFalse(list.isRunning)
        assertNull(list.problem)
        assertEquals(
            listOf(LineState.ADDED, LineState.OWNED, LineState.FAILED, LineState.FAILED, LineState.FAILED, LineState.ADDED, LineState.TWICE),
            list.lines.map { it.state },
        )
        assertEquals("Matilda" to null, list.lines[0].title to list.lines[0].note)
        assertEquals(null to ClientMessages.catalogOnShelfBook("Other worlds"), list.lines[1].title to list.lines[1].note)
        assertEquals(ClientMessages.catalogBookOnlyIsbn(), list.lines[2].note)
        assertEquals(ClientMessages.catalogBookIsbnNotFound(), list.lines[4].note)
        assertEquals(1, api.mostRunning)
        assertEquals(0, api.count("lookup"))
        assertEquals(1, api.count("startBatch"))
        assertEquals(2, api.count("addItem"))
        val library = library()
        val added = library.shelves[2].itemIds.takeLast(2).map { id -> library.items.first { it.id == id }.recordId }
        assertEquals(listOf("edition-$MATILDA", "edition-$ULYSSES"), added)
        room.model.forgetList()
        assertNull(room.state.list)
    }

    @Test
    fun theBooksOfAListComeWhileTheServerLooksForTheRest() = runTest {
        // The clock of the gateway decides when a book is found.
        val clock = TestClock()
        val slow = FaultyGateway(InMemoryGateway(clock = clock, batchDelay = 2.seconds))
        val room = Room(this, slow).apply {
            model.subscribe {}
            store.load()
        }
        room.model.addList("$MATILDA\n$ULYSSES", ItemPlace.Cart)
        assertEquals(listOf(LineState.RUNNING, LineState.RUNNING), room.states())
        clock.advance(2.seconds)
        pass(1_999)
        assertEquals(0, slow.count("getBatch"))
        pass(1)
        assertEquals(listOf(LineState.ADDED, LineState.RUNNING), room.states())
        assertEquals(1, slow.count("getBatch"))
        clock.advance(2.seconds)
        pass(2_000)
        assertEquals(listOf(LineState.ADDED, LineState.ADDED), room.states())
        assertFalse(room.state.list!!.isRunning)
    }

    @Test
    fun theListStopsWhenTheSourcesDoNotAnswer() = runTest {
        val room = room()
        for (error in listOf(apiError(429, ApiErrorCode.TOO_MANY_REQUESTS), apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))) {
            api.reject("startBatch", error)
            if (room.state.list == null) room.model.addList("$MATILDA\n$ULYSSES", ItemPlace.Cart) else room.model.continueList()
            assertNotNull(room.state.list?.problem)
            assertFalse(room.state.list!!.isRunning)
            assertTrue(room.state.list!!.lines.all { it.state == LineState.WAITING })
        }
        // The server saved the book, but its answer is lost.
        api.lose("addItem")
        room.model.continueList()
        pass(2_000)
        assertTrue(room.state.list!!.lines.all { it.state == LineState.ADDED })
        assertEquals(1, library().items.count { it.recordId == "edition-$MATILDA" })
        room.model.continueList()
        assertFalse(room.state.list!!.isRunning)
    }

    @Test
    fun aLostAnswerStartsNoSecondJob() = runTest {
        val room = room()
        api.lose("startBatch")
        room.model.addList(MATILDA, ItemPlace.Cart)
        assertEquals(ProblemKind.NO_CONNECTION, room.state.list?.problem?.kind)
        room.model.continueList()
        pass(2_000)
        assertEquals(listOf(LineState.ADDED), room.states())
        assertEquals(1, server.books.listBatches().size)
    }

    @Test
    fun aLongListIsMoreThanOneJob() = runTest {
        val room = room()
        room.model.addList(List(BookLimits.BATCH_MAX_ISBNS + 1) { generatedIsbn(it) }.joinToString("\n"), ItemPlace.Cart)
        pass(4_000)
        assertFalse(room.state.list!!.isRunning)
        assertTrue(room.state.list!!.lines.all { it.state == LineState.FAILED })
        assertEquals(2, api.count("startBatch"))
    }

    @Test
    fun theUserStopsTheList() = runTest {
        val room = room()
        val gate = api.stop("addItem")
        room.model.addList("$MATILDA\n$ULYSSES\n$DRACULA", ItemPlace.Cart)
        pass(2_000)
        room.model.stopList()
        gate.complete(Unit)
        assertEquals(listOf(LineState.ADDED, LineState.WAITING, LineState.WAITING), room.states())
        assertFalse(room.state.list!!.isRunning)
        assertEquals(1, api.count("cancelBatch"))
        room.model.continueList()
        pass(2_000)
        assertTrue(room.state.list!!.lines.all { it.state == LineState.ADDED })
    }

    @Test
    fun theRoomGetsTheCoversThatComeLater() = runTest {
        val late = LateCovers(server.books)
        val room = Room(this, FaultyGateway(object : GatewayApi by server {
            override val books = late
        })).apply {
            model.subscribe {}
            store.load()
        }
        fun cover() = room.store.state.value.library?.editions?.find { it.isbn13 == MATILDA }?.cover?.key
        room.model.addList(MATILDA, ItemPlace.Cart)
        pass(2_000)
        assertEquals(listOf(LineState.ADDED), room.states())
        assertFalse(room.state.list!!.isRunning)
        pass(10_000)
        assertEquals("cover-$MATILDA", cover())
        late.isThere = true
        pass(10_000)
        assertEquals("late", cover())
        val calls = late.calls
        pass(60_000)
        assertEquals(calls, late.calls)
    }

    @Test
    fun theListAndItsCorrectionsStay() = runTest {
        val first = room()
        first.model.typeList("$UNKNOWN\na title")
        first.model.close()
        val room = room()
        assertEquals("$UNKNOWN\na title", room.state.listText)
        room.model.addList(room.state.listText, ItemPlace.Cart)
        assertEquals("", room.state.listText)
        pass(2_000)
        assertEquals(listOf(LineState.FAILED, LineState.FAILED), room.states())
        room.model.correctLine(0, MATILDA)
        room.model.correctLine(1, " ")
        room.model.typeList(ULYSSES)
        assertEquals(listOf(MATILDA, " "), room.state.list!!.lines.map { it.correction })
        room.model.lookAgain()
        pass(2_000)
        assertEquals(listOf(LineState.ADDED), room.states())
        val item = room.state.list!!.lines[0].itemId
        assertEquals("edition-$MATILDA", library().items.first { it.id == item }.recordId)
        assertEquals(ULYSSES, room.state.listText)
    }

    @Test
    fun aFailedLineIsDoneWithItsCardByHand() = runTest {
        val room = room()
        room.model.addList("$UNKNOWN\na title", ItemPlace.Cart)
        pass(2_000)
        room.model.writeLineByHand(0)
        assertEquals(UNKNOWN, room.state.manual?.texts?.get(ManualField.ISBN))
        room.model.typeManual(ManualField.TITLE, "Found it")
        // The card of another line doesn't write over it.
        room.model.writeLineByHand(1)
        assertEquals("Found it", room.state.manual?.texts?.get(ManualField.TITLE))
        assertEquals(ClientMessages.catalogBookFinishCardFirst(), room.state.manual?.problem?.message)
        room.model.saveManual()
        room.model.placeOnCart()
        pass(1)
        assertEquals(listOf(LineState.OWNED, LineState.FAILED), room.states())
        assertEquals("a title", room.state.list!!.lines[1].text)
        room.model.writeLineByHand(1)
        assertEquals("a title", room.state.manual?.texts?.get(ManualField.TITLE))
    }

    @Test
    fun aPictureWithoutACardOpensOne() = runTest {
        val room = room()
        room.model.addCover(png, "image/png")
        assertIs<CoverState.Ready>(room.state.manual?.cover)
    }

    @Test
    fun aRemovedPictureNeverComesBack() = runTest {
        val room = room()
        room.model.writeByHand()
        val gate = api.stop("uploadCover")
        room.model.addCover(png, "image/png")
        room.model.removeCover()
        gate.complete(Unit)
        assertEquals(CoverState.None, room.state.manual?.cover)
    }

    @Test
    fun aCardIsSavedWithoutItsViewModel() = runTest {
        val room = room()
        room.model.type("A title")
        room.model.writeByHand()
        val gate = api.stop("createManual")
        room.model.addCover(png, "image/png")
        room.model.saveManual()
        room.model.close()
        val next = room()
        assertTrue(next.state.manual!!.isSaving)
        gate.complete(Unit)
        assertNull(next.state.manual)
        assertEquals("A title", next.state.inHand?.edition?.title)
        assertNotNull(next.state.inHand?.edition?.cover)
        assertEquals(1, api.count("createManual"))
    }

    @Test
    fun anIgnoredActionHasAReason() = runTest {
        val room = room()
        room.model.choose(0)
        assertNotNull(room.state.problem)
        room.model.type("x")
        assertNull(room.state.problem)
        room.model.placeOnCart()
        assertNotNull(room.state.problem)
        room.model.type("y")
        room.model.typeManual(ManualField.TITLE, "x")
        assertEquals(ClientMessages.catalogNoManual(), room.state.problem?.message)
    }

    @Test
    fun leavingAFieldAfterASaveIsNoProblem() = runTest {
        val room = room()
        room.model.type("A title")
        room.model.writeByHand()
        val gate = api.stop("createManual")
        room.model.saveManual()
        room.model.finishManual(ManualField.TITLE)
        gate.complete(Unit)
        room.model.finishManual(ManualField.TITLE)
        assertNull(room.state.problem)
        assertNotNull(room.state.inHand)
    }

    @Test
    fun theBookInTheHandStaysForANewViewModel() = runTest {
        val first = room()
        first.find(MATILDA)
        api.reject("addItem", noConnection)
        val gate = api.stop("addItem")
        first.model.placeOnCart()
        first.model.close()
        val second = room()
        assertTrue(second.state.inHand!!.isPlacing)
        gate.complete(Unit)
        assertFalse(second.state.inHand!!.isPlacing)
        assertEquals(ProblemKind.UNCONFIRMED, second.state.inHand?.problem?.kind)
        second.model.close()
        val third = room()
        assertEquals(ProblemKind.UNCONFIRMED, third.state.inHand?.problem?.kind)

        val nextGate = api.stop("addItem")
        third.model.placeOnCart()
        third.model.close()
        val last = room()
        assertEquals(MATILDA, last.state.text)
        nextGate.complete(Unit)
        assertNull(last.state.inHand)
        assertEquals("", last.state.text)
        assertEquals(CatalogText.Blank, last.state.meaning)
        assertEquals(library().cart.last(), last.state.lastPlaced?.itemId)
    }
}

/** The books of a batch get another cover after [isThere]. */
private class LateCovers(private val api: BooksApi) : BooksApi by api {
    var isThere = false
    var calls = 0

    override suspend fun startBatch(isbns: List<String>, key: String?) = api.startBatch(isbns, key).copy(coversSettled = false)

    override suspend fun getBatch(batchId: String, cursor: String?): BookBatch {
        calls++
        if (!isThere) return api.getBatch(batchId, cursor).copy(coversSettled = false)
        val batch = api.getBatch(batchId)
        return batch.copy(results = batch.results.map { it.copy(edition = it.edition?.withLateCover()) })
    }

    private fun BookEdition.withLateCover() = copy(cover = cover?.copy(key = "late"))
}
