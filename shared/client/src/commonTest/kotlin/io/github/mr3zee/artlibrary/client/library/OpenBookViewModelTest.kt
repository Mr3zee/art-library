package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.deleteItem
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.client.unreadable
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.toWords
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest

@OptIn(ExperimentalCoroutinesApi::class)
class OpenBookViewModelTest {
    private val server = InMemoryGateway()
    private val api = FaultyGateway(server)
    private lateinit var drafts: Drafts

    private inner class Room(scope: TestScope, val store: LibraryStore = LibraryStore(api.library), order: DateOrder = DateOrder.DAY_FIRST) {
        private val dispatcher = UnconfinedTestDispatcher(scope.testScheduler)
        val model = OpenBookViewModel(store, drafts, order, server.sharing, dispatcher).apply { subscribe {} }
        val state get() = model.state.value
        val entry get() = state.entry

        fun write(date: String, quarters: Int? = null, review: String = "") {
            model.writeEntry()
            model.typeDate(date)
            model.stampRating(quarters)
            model.typeReview(review)
        }
    }

    private fun TestScope.room(): Room {
        if (!::drafts.isInitialized) drafts = Drafts(UnconfinedTestDispatcher(testScheduler))
        return Room(this)
    }

    private suspend fun items() = server.library.getLibrary().items

    private suspend fun saved(id: String): LibraryItem = items().first { it.id == id }

    private suspend fun itemWith(status: BuiltInStatus) =
        items().first { it.status == StatusRef.BuiltIn(status) && it.reads.isEmpty() }.id

    private suspend fun crateIds() = server.library.getLibrary().crate.map { it.item.id }

    private suspend fun readItem() = items().first { it.reads.size == 2 }.id

    private suspend fun TestScope.open(itemId: String) = room().apply {
        store.load()
        model.pullOut(itemId)
    }

    private val failures: List<GatewayException> =
        listOf(noConnection, unreadable, apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))

    @Test
    fun addsARead() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.write("march 2015", 35, " Good. ")
        assertEquals("March 2015", room.entry?.understoodDate)
        val gate = api.stop("addRead")
        room.model.saveEntry()

        // The card and the ribbon change before the server answers.
        assertTrue(room.entry!!.isSaving)
        assertEquals("2015-03", room.state.book?.latestRead?.date)
        assertEquals(Ribbon.BuiltIn(BuiltInStatus.FINISHED), room.state.book?.ribbon)
        room.model.typeDate("2016")
        room.model.saveEntry()
        room.model.cancelEntry()
        room.model.editEntry(UNSAVED_READ_ID)
        room.model.crossOut(UNSAVED_READ_ID)
        assertEquals("march 2015", room.entry?.date)
        assertEquals(ClientMessages.itemStillSaving(), room.state.problem?.message)

        gate.complete(Unit)
        assertNull(room.entry)
        assertNull(room.state.problem)
        val read = saved(id).reads.single()
        assertEquals(ReadRequest("2015-03", 35, "Good."), ReadRequest(read.date, read.ratingQuarters, read.review))
        assertEquals(read, room.state.book?.reads?.single())
        assertEquals(1, api.count("addRead"))
    }

    @Test
    fun theFirstReadChangesOnlyUnreadAndReading() = runTest {
        for (status in listOf(BuiltInStatus.IN_PROGRESS, BuiltInStatus.POSTPONED)) {
            val room = open(itemWith(status))
            room.write("2015")
            api.stop("addRead").let { gate ->
                room.model.saveEntry()
                val expected = if (status == BuiltInStatus.IN_PROGRESS) BuiltInStatus.FINISHED else status
                assertEquals(Ribbon.BuiltIn(expected), room.state.book?.ribbon)
                gate.complete(Unit)
                assertEquals(Ribbon.BuiltIn(expected), room.state.book?.ribbon)
            }
        }
    }

    @Test
    fun thePreviewHasTheOrderOfTheServer() = runTest {
        val id = readItem()
        val room = open(id)
        for (date in listOf("2000", "", "2015-06", "2030", "2015-06", "")) {
            room.write(date, review = "x$date")
            val gate = api.stop("addRead")
            room.model.saveEntry()
            val preview = room.state.book!!.reads.map { it.date to it.review }
            gate.complete(Unit)
            assertEquals(saved(id).reads.map { it.date to it.review }, preview)
        }
        val read = saved(id).reads.first()
        room.model.editEntry(read.id)
        room.model.typeDate("1999")
        val gate = api.stop("updateRead")
        room.model.saveEntry()
        val preview = room.state.book!!.reads
        gate.complete(Unit)
        assertEquals(saved(id).reads, preview)
    }

    /** A change to the date of another read isn't here: only the server knows which of the two reads is newer. */
    @Test
    fun thePreviewHasTheOrderOfTheServerForRandomDates() = runTest {
        val random = Random(1)
        val id = readItem()
        val room = open(id)
        repeat(40) { step ->
            val reads = saved(id).reads
            val old = reads.random(random)
            val isNew = reads.size < 4 || random.nextInt(3) == 0
            val date = listOf(null, "2019", "2020", "2020-03", "2020-03-01", "2021", "2022-07").filter { date ->
                isNew || date == old.date || reads.none { it.date == date }
            }.random(random)
            if (isNew) room.model.writeEntry() else room.model.editEntry(old.id)
            room.model.typeDate(date.orEmpty())
            room.model.typeReview("Step $step")
            val gate = api.stop(if (isNew) "addRead" else "updateRead")
            room.model.saveEntry()
            val preview = room.state.book!!.reads.map { it.date to it.review }
            gate.complete(Unit)
            assertEquals(saved(id).reads.map { it.date to it.review }, preview, "step $step")
        }
    }

    @Test
    fun aReadLosesItsDate() = runTest {
        val id = readItem()
        val room = open(id)
        val (newest, other) = saved(id).reads
        room.model.editEntry(newest.id)
        room.model.typeDate("")
        room.model.saveEntry()
        assertNull(room.entry)
        assertEquals(listOf(other, newest.copy(date = null)), saved(id).reads)
        assertEquals(saved(id).reads, room.state.book?.reads)

        // The form of a read without a date is empty, and it isn't a new line that goes away.
        room.model.editEntry(newest.id)
        assertEquals("", room.entry?.date)
        room.model.putBack()
        room.model.pullOut(id)
        assertEquals(newest.id, room.entry?.readId)
        room.model.saveEntry()
        assertNull(room.entry)
        assertEquals(1, api.count("updateRead"))
    }

    @Test
    fun aReadNeedsNoValue() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.model.writeEntry("22 December 2026")
        room.model.typeDate("")
        room.model.saveEntry()
        assertNull(room.entry)
        val read = saved(id).reads.single()
        assertEquals(Experience(read.id), read)
        assertEquals(StatusRef.BuiltIn(BuiltInStatus.FINISHED), saved(id).status)
    }

    @Test
    fun readsADateInTheOrderOfTheLocale() = runTest {
        for ((order, date) in mapOf(DateOrder.DAY_FIRST to "2015-04-03", DateOrder.MONTH_FIRST to "2015-03-04")) {
            val id = itemWith(BuiltInStatus.NOT_STARTED)
            open(id)
            val room = Room(this, order = order)
            room.store.load()
            room.model.pullOut(id)
            room.write("3/4/2015")
            assertEquals(PartialDate.parse(date).valueOrNull()?.toWords(), room.entry?.understoodDate)
            room.model.saveEntry()
            assertEquals(date, saved(id).reads.single().date)
        }
    }

    @Test
    fun checksTheFields() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.model.writeEntry()
        room.model.finishDate()
        assertNull(room.entry?.dateProblem)
        room.model.typeDate("20")
        assertNull(room.entry?.dateProblem)
        assertNull(room.entry?.understoodDate)
        room.model.finishDate()
        assertNotNull(room.entry?.dateProblem)
        room.model.typeDate("2015")
        assertNull(room.entry?.dateProblem)
        room.model.typeDate("20")
        room.model.saveEntry()
        assertNotNull(room.entry?.dateProblem)
        room.model.typeDate(" ")
        room.model.finishDate()
        assertNull(room.entry?.dateProblem)
        assertNull(room.entry?.understoodDate)

        room.model.typeDate("2015")
        room.model.stampRating(39)
        assertEquals("9.75", room.entry?.rating?.text)
        room.model.stampRating(40)
        for (quarters in listOf(41, 3, 0, -4)) room.model.stampRating(quarters)
        assertEquals(40, room.entry?.rating?.quarters)
        room.model.stampRating(null)
        assertNull(room.entry?.rating)

        room.model.typeReview("a".repeat(LibraryLimits.REVIEW_MAX_LENGTH - 501))
        assertNull(room.entry?.reviewRemaining)
        room.model.typeReview("a".repeat(LibraryLimits.REVIEW_MAX_LENGTH - 500))
        assertEquals(500, room.entry?.reviewRemaining)
        room.model.typeReview("a".repeat(LibraryLimits.REVIEW_MAX_LENGTH + 2))
        assertEquals(-2, room.entry?.reviewRemaining)
        assertNotNull(room.entry?.reviewProblem)
        room.model.saveEntry()
        assertNotNull(room.entry)
        assertEquals(0, api.count("addRead"))
    }

    @Test
    fun startsWithTheDateOfTheUi() = runTest {
        val room = open(itemWith(BuiltInStatus.NOT_STARTED))
        room.model.writeEntry("2026-12-22")
        assertEquals("22 December 2026", room.entry?.understoodDate)
        room.model.typeReview("Text")
        room.model.writeEntry("2020")
        assertEquals("Text", room.entry?.review)
        room.model.cancelEntry()
        assertNull(room.entry)
    }

    @Test
    fun aNewLineWithOnlyItsFirstDateGoesAway() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val other = readItem()
        val room = open(id)
        val changes: List<Pair<String, OpenBookViewModel.() -> Unit>> = listOf(
            "date" to { typeDate("2020") },
            "no date" to { typeDate("") },
            "rating" to { stampRating(4) },
            "review" to { typeReview("Text") },
        )
        for (close in listOf<OpenBookViewModel.() -> Unit>({ putBack() }, { pullOut(other) })) {
            room.model.writeEntry("22 December 2026")
            room.model.close()
            room.model.pullOut(id)
            assertNull(room.entry)
            for ((name, change) in changes) {
                room.model.writeEntry("22 December 2026")
                room.model.change()
                room.model.close()
                room.model.pullOut(id)
                assertNotNull(room.entry, name)
                room.model.cancelEntry()
            }
        }
        // The session ends, and the reader comes back on another day.
        room.model.writeEntry("22 December 2026")
        val next = open(id)
        assertNull(next.entry)
        next.model.writeEntry("22 December 2026")
        next.model.writeEntry("23 December 2026")
        assertEquals("23 December 2026", next.entry?.date)
    }

    @Test
    fun aLineThatTheUserSavedStaysAfterAFailure() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.model.writeEntry("22 December 2026")
        val gate = api.stop("addRead")
        api.reject("addRead", apiError(400, ApiErrorCode.BAD_REQUEST))
        room.model.saveEntry()
        room.model.putBack()
        gate.complete(Unit)
        room.model.pullOut(id)
        assertEquals("22 December 2026", room.entry?.date)
    }

    @Test
    fun changesARead() = runTest {
        val id = readItem()
        val room = open(id)
        val read = saved(id).reads[0]
        room.model.editEntry(read.id)
        assertEquals("2 March 2024", room.entry?.date)
        assertEquals(read.review, room.entry?.review)
        room.model.saveEntry()
        assertNull(room.entry)
        assertEquals(0, api.count("updateRead"))

        room.model.editEntry(read.id)
        room.model.stampRating(12)
        room.model.typeReview("  ")
        room.model.saveEntry()
        assertNull(room.entry)
        assertEquals(read.copy(ratingQuarters = 12, review = null), saved(id).reads[0])
        assertEquals(saved(id).reads, room.state.book?.reads)
        room.model.editEntry("unknown")
        assertNull(room.entry)
    }

    @Test
    fun keepsTheLineAfterARejection() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.write("2015", 20, "Text")
        api.reject("addRead", apiError(400, ApiErrorCode.BAD_REQUEST))
        room.model.saveEntry()
        assertEquals("Text", room.entry?.review)
        assertFalse(room.entry!!.isSaving)
        assertEquals(ProblemKind.REJECTED, room.state.problem?.kind)
        assertEquals(emptyList(), room.state.book?.reads)
        assertEquals(Ribbon.BuiltIn(BuiltInStatus.NOT_STARTED), room.state.book?.ribbon)
        room.model.saveEntry()
        assertNull(room.entry)
        assertNull(room.state.problem)
    }

    @Test
    fun anUnknownResultNeverWritesALineTwice() = runTest {
        val id = readItem()
        val room = open(id)
        for (failure in failures) {
            room.write("2015", 20, "Same text")
            api.lose("addRead", failure)
            val before = saved(id).reads.size
            room.model.saveEntry()
            assertNull(room.entry)
            assertNull(room.state.problem)
            assertEquals(before + 1, saved(id).reads.size)
            assertEquals(saved(id).reads, room.state.book?.reads)

            // The old line with the same values isn't the new one.
            room.write("2015", 20, "Same text")
            api.reject("addRead", failure)
            room.model.saveEntry()
            assertEquals(ProblemKind.UNCONFIRMED, room.state.problem?.kind)
            assertEquals("Same text", room.entry?.review)
            assertEquals(before + 1, room.state.book?.reads?.size)
            room.model.cancelEntry()
        }
        val read = saved(id).reads.first()
        room.model.editEntry(read.id)
        room.model.stampRating(4)
        api.lose("updateRead")
        room.model.saveEntry()
        assertNull(room.entry)
        assertEquals(4, room.state.book?.reads?.first()?.ratingQuarters)
    }

    @Test
    fun keepsTheLineWhenTheReloadFailsToo() = runTest {
        val room = open(itemWith(BuiltInStatus.NOT_STARTED))
        room.write("2015")
        api.lose("addRead")
        api.reject("getLibrary", noConnection)
        room.model.saveEntry()
        assertEquals("2015", room.entry?.date)
        assertEquals(ProblemKind.UNCONFIRMED, room.state.problem?.kind)

        // The library still doesn't load, so the line can't be sent again.
        api.reject("getLibrary", noConnection)
        room.model.saveEntry()
        assertEquals("2015", room.entry?.date)
        assertEquals(1, api.count("addRead"))
        // Now it loads, and it has the line.
        room.model.saveEntry()
        assertNull(room.entry)
        assertNull(room.state.problem)
        assertEquals(1, api.count("addRead"))
        assertEquals(1, room.state.book?.reads?.size)
    }

    private suspend fun Room.loseEntry() {
        write("2015", 20, "First text")
        api.lose("addRead")
        api.reject("getLibrary", noConnection)
        model.saveEntry()
        assertEquals(ProblemKind.UNCONFIRMED, state.problem?.kind)
    }

    @Test
    fun theNextLoadClosesALineThatWasSaved() = runTest {
        val room = open(itemWith(BuiltInStatus.NOT_STARTED))
        room.loseEntry()
        room.store.refresh()
        assertNull(room.entry)
        assertNull(room.state.problem)
        assertEquals(1, room.state.book?.reads?.size)
    }

    @Test
    fun aNewTextAfterALostAnswerChangesTheSavedLine() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        for (loadsBeforeTheSave in listOf(false, true)) {
            val room = open(id)
            val size = saved(id).reads.size
            room.loseEntry()
            room.model.typeReview("Second text")
            if (loadsBeforeTheSave) {
                room.store.refresh()
                assertEquals("Second text", room.entry?.review)
                assertNotNull(room.entry?.readId)
            }
            room.model.saveEntry()
            assertNull(room.entry)
            assertEquals(size + 1, saved(id).reads.size)
            assertEquals("Second text", saved(id).reads[0].review)
        }
        assertEquals(2, api.count("addRead"))
    }

    @Test
    fun aLineThatWasReallyLostIsSentAgain() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.write("2015")
        api.reject("addRead", noConnection)
        api.reject("getLibrary", noConnection)
        room.model.saveEntry()
        room.model.saveEntry()
        assertNull(room.entry)
        assertEquals(1, saved(id).reads.size)
        assertEquals(2, api.count("addRead"))
    }

    @Test
    fun aSaveEndsWithoutItsViewModel() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.write("2015")
        val gate = api.stop("addRead")
        room.model.saveEntry()
        room.model.close()
        val next = Room(this, room.store)
        next.model.pullOut(id)
        assertTrue(next.entry!!.isSaving)
        gate.complete(Unit)
        assertNull(next.entry)
        assertEquals(1, next.state.book?.reads?.size)
        assertEquals(1, saved(id).reads.size)
        assertEquals(1, api.count("addRead"))
        assertEquals(1, api.count("getLibrary"))
    }

    @Test
    fun savesTheLinesOfTwoBooks() = runTest {
        val first = itemWith(BuiltInStatus.NOT_STARTED)
        val second = readItem()
        val room = open(first)
        val gate = api.stop("addRead")
        room.write("2015")
        room.model.saveEntry()
        room.model.pullOut(second)
        room.write("2016")
        room.model.saveEntry()
        assertTrue(room.entry!!.isSaving)
        assertEquals("2024-03-02", room.state.book?.latestRead?.date)
        gate.complete(Unit)
        assertNull(room.entry)
        assertEquals(1, saved(first).reads.size)
        assertEquals(3, saved(second).reads.size)
        assertEquals(1, api.mostRunning)
    }

    @Test
    fun aRemovedLineAndANewLineBothStay() = runTest {
        val id = readItem()
        val room = open(id)
        val read = saved(id).reads[0]
        room.write("2001", review = "New line")
        room.model.editEntry(read.id)
        room.model.typeReview("Changed line")
        server.library.crossOutRead(read.id)
        room.store.refresh()
        assertEquals("Changed line", room.entry?.review)
        assertEquals(ClientMessages.bookLineRemoved(), room.state.problem?.message)
        room.model.saveEntry()
        assertNull(room.entry)
        room.model.writeEntry()
        assertEquals("New line", room.entry?.review)
        room.model.saveEntry()
        assertEquals(setOf("New line", "Changed line"), saved(id).reads.mapNotNull { it.review }.toSet() - "Slow at the start, then impossible to put down.")
    }

    @Test
    fun anIgnoredActionHasAReason() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        val actions = listOf<OpenBookViewModel.() -> Unit>(
            { typeDate("2015") }, { saveEntry() }, { cancelEntry() }, { typeReview("x") }, { stampRating(41) },
            { editEntry("unknown") }, { crossOut("unknown") }, { crossOutOpinion() }, { crossOutNotes() }, { writeAgain("unknown") }, { rubOut("unknown") }, { setStatus(StatusRef.Custom("unknown")) },
            { editStatus("unknown") }, { removeStatus("unknown") }, { saveStatus() }, { typeStatusName("x") }, { cancelStatus() },
        )
        for (action in actions) {
            room.model.dismissProblem()
            room.model.action()
            assertNotNull(room.state.problem)
        }
        room.model.putBack()
        room.model.writeEntry()
        assertNotNull(room.state.problem)
    }

    @Test
    fun loadsTheLibraryAgainAfterAGap() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        server.library.setFormat(id, BookFormat.EBOOK)
        room.write("2015")
        room.model.saveEntry()
        assertNull(room.entry)
        assertEquals(BookFormat.EBOOK, room.state.book?.format)
        assertEquals(2, api.count("getLibrary"))
    }

    @Test
    fun anUnfinishedLineStaysWithItsBook() = runTest {
        val first = itemWith(BuiltInStatus.NOT_STARTED)
        val second = readItem()
        val room = open(first)
        room.write("2015", 28, "Half a")
        room.model.putBack()
        assertNull(room.entry)
        room.model.pullOut(second)
        assertNull(room.entry)
        val read = saved(second).reads[0].id
        room.write("2001")
        room.model.editEntry(read)
        room.model.typeReview("Changed")
        room.model.writeEntry()
        assertEquals("2001", room.entry?.date)
        room.model.editEntry(read)
        assertEquals("Changed", room.entry?.review)
        room.model.pullOut(first)
        assertEquals("Half a", room.entry?.review)

        // A new view model of the same session has it too.
        val next = open(first)
        assertEquals("Half a", next.entry?.review)
    }

    @Test
    fun aProblemOfAClosedBookIsStillShown() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.write("2015")
        val gate = api.stop("addRead")
        api.reject("addRead", apiError(400, ApiErrorCode.BAD_REQUEST))
        room.model.saveEntry()
        room.model.putBack()
        gate.complete(Unit)
        assertNull(room.state.book)
        assertNotNull(room.state.problem)
        room.model.pullOut(id)
        assertNull(room.state.problem)
        assertEquals("2015", room.entry?.date)
    }

    @Test
    fun aLineThatAnotherDeviceRemovedBecomesANewLine() = runTest {
        val id = readItem()
        val room = open(id)
        val read = saved(id).reads[0]
        room.model.editEntry(read.id)
        room.model.typeReview("My long text")
        server.library.crossOutRead(read.id)
        room.model.saveEntry()
        assertNull(room.entry?.readId)
        assertEquals("My long text", room.entry?.review)
        assertEquals(ClientMessages.bookLineRemoved(), room.state.problem?.message)
        room.model.saveEntry()
        assertEquals("My long text", saved(id).reads[0].review)
    }

    // The crossed-out lines.

    private val Room.lines get() = state.book!!.crossedOut

    /** A preview has other IDs than the server. */
    private fun LibraryItem.content() = listOf(
        reads.map { it.copy(id = "") }, opinion, privateNotes, crossedOut.map { it.copy(id = "") }, status,
    )

    private fun Room.content() = store.state.value.library!!.items.single { it.id == state.book!!.itemId }.content()

    /** Runs an action, and checks that the room shows the result of the server before the server answers. */
    private suspend fun Room.shownAtOnce(call: String, action: OpenBookViewModel.() -> Unit) {
        val gate = api.stop(call)
        model.action()
        assertNull(state.problem)
        val preview = content()
        gate.complete(Unit)
        assertNull(state.problem)
        assertEquals(saved(state.book!!.itemId).content(), preview)
        assertEquals(preview, content())
    }

    @Test
    fun aCrossedOutLineStaysAndCanBeWrittenAgain() = runTest {
        val id = readItem()
        server.library.addRead(id, ReadRequest(saved(id).reads[1].date, 12, "Same date"))
        val room = open(id)
        val reads = saved(id).reads
        assertEquals(3, reads.size)
        room.model.editEntry(reads[1].id)
        room.shownAtOnce("crossOutRead") { crossOut(reads[1].id) }
        assertNull(room.entry)
        assertEquals(listOf(reads[0], reads[2]), room.state.book?.reads)
        assertEquals(listOf(reads[1].review to 1), room.lines.map { it.text to it.readsAbove })

        for (read in listOf(reads[2], reads[0])) room.shownAtOnce("crossOutRead") { crossOut(read.id) }
        assertEquals(emptyList(), room.state.book?.reads)
        assertEquals(reads.map { it.review }, room.lines.map { it.text })
        assertNull(room.state.book?.shelfRating)
        for (index in listOf(1, 0, 0)) room.shownAtOnce("restoreLine") { writeAgain(room.lines[index].id) }
        assertEquals(reads.map { it.toRequest() }, room.state.book?.reads?.map { it.toRequest() })
        assertEquals(emptyList(), room.lines)
    }

    @Test
    fun rubbingOutNeedsTwoPresses() = runTest {
        val id = readItem()
        val room = open(id)
        for (read in saved(id).reads) room.model.crossOut(read.id)
        val (first, second) = room.lines
        room.model.rubOut(first.id)
        assertEquals(first.id, room.state.rubbingId)
        // The first press for another line is not the second press for this one.
        room.model.rubOut(second.id)
        assertEquals(second.id, room.state.rubbingId)
        room.model.leaveLine()
        assertNull(room.state.rubbingId)
        assertEquals(0, api.count("rubOutLine"))
        assertEquals(2, saved(id).crossedOut.size)

        room.model.rubOut(first.id)
        room.shownAtOnce("rubOutLine") { rubOut(first.id) }
        assertNull(room.state.rubbingId)
        assertEquals(listOf(second), room.lines)
        assertEquals(1, api.count("rubOutLine"))
        room.model.rubOut(first.id)
        assertEquals(ProblemKind.NOT_FOUND, room.state.problem?.kind)
        assertNull(room.state.rubbingId)
    }

    @Test
    fun eachOtherActionStopsTheRubbing() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val other = readItem()
        val room = open(id)
        room.writeNotes("Old")
        room.model.saveNotes()
        room.model.crossOutNotes()
        room.writeOpinion(16, "Old")
        room.model.saveEntry()
        room.model.crossOutOpinion()
        val line = room.lines.single().id
        val actions = listOf<OpenBookViewModel.() -> Unit>(
            { writeEntry() }, { typeDate("2020") }, { stampRating(20) }, { typeReview("Text") }, { cancelEntry() },
            { writeOpinion() }, { saveEntry() }, { openNotes() }, { typeNotes("Text") }, { cancelNotes() }, { openNotes() }, { saveNotes() },
            { setStatus(StatusRef.BuiltIn(BuiltInStatus.IN_PROGRESS)) }, { setFormat(BookFormat.EBOOK) }, { setHidden(true) }, { setHidden(false) },
            { writeStatus() }, { typeStatusName("Lent") }, { cancelStatus() },
            { crossOutOpinion() }, { crossOut("unknown") }, { editEntry("unknown") }, { crossOutNotes() }, { rubOut("unknown") }, { writeAgain("unknown") },
            { putBack(); pullOut(id) }, { pullOut(other); pullOut(id) }, { leaveLine() },
        )
        for ((index, action) in actions.withIndex()) {
            room.model.rubOut(line)
            assertEquals(line, room.state.rubbingId, "$index")
            room.model.action()
            assertNull(room.state.rubbingId, "$index")
        }
        // The answer to an earlier change is no action of the user.
        room.model.rubOut(line)
        server.library.setFormat(other, BookFormat.EBOOK)
        room.store.refresh()
        assertEquals(line, room.state.rubbingId)
        // Another device rubbed the line out.
        server.library.rubOutLine(line)
        room.store.refresh()
        assertNull(room.state.rubbingId)
        assertEquals(0, api.count("rubOutLine"))
    }

    @Test
    fun aSessionEndStopsTheRubbing() = runTest {
        val id = readItem()
        val room = open(id)
        room.model.crossOut(saved(id).reads[0].id)
        room.model.rubOut(room.lines.single().id)
        room.model.putBack()
        drafts.clear()
        room.store.clear()
        assertNull(room.state.rubbingId)
        assertEquals(emptyList(), room.state.crossedOutNotes)
        room.store.refresh()
        room.model.pullOut(id)
        assertNull(room.state.rubbingId)
    }

    @Test
    fun aLineOnItsWayHasNoWayBackYet() = runTest {
        val id = readItem()
        val room = open(id)
        val gate = api.stop("crossOutRead")
        room.model.crossOut(saved(id).reads[0].id)
        val line = room.lines.single().id
        for (action in listOf(room.model::writeAgain, room.model::rubOut)) {
            room.model.dismissProblem()
            action(line)
            assertEquals(ClientMessages.itemStillSaving(), room.state.problem?.message)
        }
        assertNull(room.state.rubbingId)
        gate.complete(Unit)
        room.model.writeAgain(room.lines.single().id)
        assertEquals(2, room.state.book?.reads?.size)
    }

    @Test
    fun aFailedStepKeepsTheLine() = runTest {
        val id = readItem()
        val room = open(id)
        val before = saved(id).reads
        api.reject("crossOutRead", apiError(429, ApiErrorCode.CROSSED_OUT_LIMIT))
        room.model.crossOut(before[0].id)
        assertEquals(ProblemKind.REJECTED, room.state.problem?.kind)
        assertEquals(before, room.state.book?.reads)
        room.model.crossOut(before[0].id)
        val lines = room.lines
        for (call in listOf("restoreLine", "rubOutLine")) {
            api.reject(call, apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
            if (call == "restoreLine") room.model.writeAgain(lines[0].id) else repeat(2) { room.model.rubOut(lines[0].id) }
            assertNotNull(room.state.problem)
            assertEquals(lines, room.lines)
            assertNull(room.state.rubbingId)
        }
        // The server has the change, and only its answer is lost.
        api.lose("restoreLine")
        room.model.writeAgain(lines[0].id)
        assertNull(room.state.problem)
        assertEquals(before.size, saved(id).reads.size)
        assertEquals(emptyList(), room.lines)
    }

    @Test
    fun aBookOnTheCartHasNoWayBackForALine() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.writeOpinion(16)
        room.model.saveEntry()
        room.model.crossOutOpinion()
        server.library.moveItem(id, ItemTarget(ItemPlace.Cart, 0))
        room.store.refresh()
        room.model.writeAgain(room.lines.single().id)
        assertEquals(ClientMessages.bookShelfFirst(), room.state.problem?.message)
        assertEquals(0, api.count("restoreLine"))
        repeat(2) { room.model.rubOut(room.lines.single().id) }
        assertEquals(emptyList(), room.lines)
    }

    /** The form shows an older text, so the user doesn't know what the save replaces. */
    @Test
    fun aSaveKeepsATextOfAnotherDevice() = runTest {
        val id = readItem()
        val room = open(id)
        val read = saved(id).reads[0]
        room.model.editEntry(read.id)
        room.model.typeReview("Mine")
        val theirs = ReadRequest("2001", 12, "Theirs")
        server.library.updateRead(read.id, UpdateReadRequest(theirs, read.toRequest()))
        room.store.refresh()
        room.model.saveEntry()
        assertEquals("Mine", saved(id).reads.first { it.id == read.id }.review)
        assertEquals(listOf("Theirs"), room.lines.map { it.text })

        // The form showed this text, so the server keeps nothing.
        room.model.editEntry(read.id)
        room.model.typeReview("Mine again")
        room.model.saveEntry()
        assertEquals(1, room.lines.size)

        room.model.openNotes()
        room.model.typeNotes("Mine")
        room.writeOpinion(null, "Mine")
        server.library.setPrivateNotes(id, PrivateNotesRequest("Theirs"))
        server.library.setOpinion(id, OpinionRequest(8, "Theirs"))
        room.store.refresh()
        room.model.saveNotes()
        room.model.saveEntry()
        assertEquals(listOf("Theirs"), room.state.crossedOutNotes.map { it.text })
        assertEquals(listOf("Theirs", "Theirs"), room.lines.map { it.text })
        assertEquals("Mine" to "Mine", saved(id).let { it.privateNotes to it.opinion?.review })
    }

    /** The first save has an unknown result, and the server can have it. Its text is no text of another device. */
    @Test
    fun aSecondTryKeepsNoTextOfTheFirstOne() = runTest {
        val id = readItem()
        val room = open(id)
        val read = saved(id).reads[0].id
        val steps = mapOf<String, (String) -> Unit>(
            "updateRead" to { text -> if (room.entry == null) room.model.editEntry(read); room.model.typeReview(text); room.model.saveEntry() },
            "setOpinion" to { text -> if (room.entry == null) room.model.writeOpinion(); room.model.typeReview(text); room.model.saveEntry() },
            "setPrivateNotes" to { text -> if (room.state.notesDraft == null) room.model.openNotes(); room.model.typeNotes(text); room.model.saveNotes() },
        )
        for ((call, save) in steps) {
            api.lose(call)
            api.reject("getLibrary", noConnection)
            save("First try")
            assertEquals(ProblemKind.UNCONFIRMED, room.state.problem?.kind, call)
            save("Second try")
            assertNull(room.state.problem, call)
        }
        assertEquals(emptyList(), saved(id).crossedOut)
    }

    @Test
    fun theNotesAreExchangedWithACrossedOutNote() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.writeNotes("First")
        room.model.saveNotes()
        // The open note stays open for the next text.
        room.model.openNotes()
        room.shownAtOnce("setPrivateNotes") { crossOutNotes() }
        assertEquals("", room.state.notesDraft?.text)
        assertEquals(listOf("First"), room.state.crossedOutNotes.map { it.text })
        assertEquals(emptyList(), room.lines)
        room.model.typeNotes("Second")
        // The text of the open note is saved first, so it isn't lost.
        room.model.writeAgain(room.state.crossedOutNotes.single().id)
        assertNull(room.state.problem)
        assertEquals("First", room.state.notesDraft?.text)
        assertEquals("First", saved(id).privateNotes)
        assertEquals(listOf("Second"), room.state.crossedOutNotes.map { it.text })
        room.model.cancelNotes()
        room.shownAtOnce("restoreLine") { writeAgain(room.state.crossedOutNotes.single().id) }
        assertEquals("Second", room.state.privateNotes)

        // A failure brings the text of the user back into the note.
        room.writeNotes("Third")
        api.reject("setPrivateNotes", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        room.model.writeAgain(room.state.crossedOutNotes.single().id)
        assertNotNull(room.state.problem)
        assertEquals("Third", room.state.notesDraft?.text)
        assertEquals("Second", saved(id).privateNotes)
        assertEquals(0, saved(id).crossedOut.count { it.text == "Second" })
    }

    @Test
    fun theOpinionIsExchangedWithItsLine() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        for (text in listOf("First", "Second")) {
            room.writeOpinion(16, text)
            room.model.saveEntry()
            if (text == "First") room.shownAtOnce("setOpinion") { crossOutOpinion() }
        }
        room.shownAtOnce("restoreLine") { writeAgain(room.lines.single().id) }
        assertEquals("First", room.state.book?.opinion?.review)
        assertEquals(listOf("Second"), room.lines.map { it.text })
        assertFalse(room.state.offersOpinion)
    }

    // The line "Not finished".

    private fun Room.writeOpinion(quarters: Int?, review: String = "") {
        model.writeOpinion()
        model.stampRating(quarters)
        model.typeReview(review)
    }

    @Test
    fun writesChangesAndCrossesOutTheOpinion() = runTest {
        val id = itemWith(BuiltInStatus.POSTPONED)
        val room = open(id)
        assertTrue(room.state.offersOpinion)
        room.writeOpinion(17, " Too slow. ")
        // This line has no date.
        room.model.typeDate("2015")
        assertEquals(true to "", room.entry?.let { it.isOpinion to it.date })
        val gate = api.stop("setOpinion")
        room.model.saveEntry()
        // The card and the sticker change before the server answers. The ribbon stays.
        assertEquals(Opinion(17, "Too slow."), room.state.book?.opinion)
        assertEquals("4.25", room.state.book?.shelfRating?.text)
        assertEquals(Ribbon.BuiltIn(BuiltInStatus.POSTPONED), room.state.book?.ribbon)
        assertTrue(room.entry!!.isSaving)
        room.model.writeOpinion()
        room.model.crossOutOpinion()
        assertEquals(ClientMessages.itemStillSaving(), room.state.problem?.message)
        gate.complete(Unit)
        assertNull(room.entry)
        assertFalse(room.state.offersOpinion)
        assertEquals(Opinion(17, "Too slow."), saved(id).opinion)

        room.model.writeOpinion()
        assertEquals(17 to "Too slow.", room.entry?.let { it.rating?.quarters to it.review })
        // Nothing changed, so nothing is sent.
        room.model.saveEntry()
        assertNull(room.entry)
        assertEquals(1, api.count("setOpinion"))
        room.writeOpinion(null, "Too slow.")
        room.model.saveEntry()
        assertEquals(Opinion(review = "Too slow."), saved(id).opinion)
        assertNull(room.state.book?.shelfRating)

        room.model.writeOpinion()
        room.model.crossOutOpinion()
        assertNull(room.entry)
        assertNull(room.state.book?.opinion)
        assertTrue(room.state.offersOpinion)
        assertEquals(listOf("Too slow."), room.lines.map { it.text })
        assertNull(saved(id).opinion)
        room.model.crossOutOpinion()
        assertEquals(ProblemKind.NOT_FOUND, room.state.problem?.kind)
    }

    /** An empty line isn't an opinion. A saved one is crossed out. */
    @Test
    fun savingAnEmptyOpinionCrossesItOut() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.writeOpinion(null, " ")
        room.model.saveEntry()
        assertNull(room.entry)
        assertEquals(0, api.count("setOpinion"))
        room.writeOpinion(16)
        room.model.saveEntry()
        room.writeOpinion(null)
        room.model.saveEntry()
        assertNull(room.entry)
        assertNull(room.state.book?.opinion)
        assertEquals(listOf(16), room.lines.map { it.ratingQuarters })
    }

    @Test
    fun aNewOpinionWithoutAnyTextGoesAway() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.model.writeOpinion()
        room.model.putBack()
        room.model.pullOut(id)
        assertNull(room.entry)
        room.writeOpinion(16)
        room.model.putBack()
        room.model.pullOut(id)
        assertEquals(true to 16, room.entry?.let { it.isOpinion to it.rating?.quarters })
        // The line of a read and this line are two drafts.
        room.model.writeEntry("22 December 2026")
        assertEquals(false to null, room.entry?.let { it.isOpinion to it.rating })
        room.model.cancelEntry()
        room.model.writeOpinion()
        assertEquals(16, room.entry?.rating?.quarters)
        room.model.cancelEntry()
        assertNull(room.entry)
        assertNull(saved(id).opinion)
    }

    /** P-086: the opinion stays, and the sticker shows the latest read. */
    @Test
    fun aReadAfterTheOpinionKeepsIt() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.writeOpinion(16, "Too slow")
        room.model.saveEntry()
        room.write("2020", 36)
        room.model.saveEntry()
        assertEquals(Opinion(16, "Too slow"), room.state.book?.opinion)
        assertEquals("9", room.state.book?.shelfRating?.text)
        room.write("2021")
        room.model.saveEntry()
        assertNull(room.state.book?.shelfRating)
        assertFalse(room.state.offersOpinion)
        room.model.crossOutOpinion()
        // The card offers this line only for a book without a read.
        assertFalse(room.state.offersOpinion)
        assertNull(saved(id).opinion)
        assertEquals(2, saved(id).reads.size)
    }

    @Test
    fun keepsTheOpinionAfterAFailure() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.writeOpinion(16, "Text")
        api.reject("setOpinion", apiError(400, ApiErrorCode.BAD_REQUEST))
        room.model.saveEntry()
        assertEquals("Text", room.entry?.review)
        assertEquals(ProblemKind.REJECTED, room.state.problem?.kind)
        assertNull(room.state.book?.opinion)
        for (failure in failures) {
            // The server has the line, or it doesn't have it.
            api.lose("setOpinion", failure)
            room.model.saveEntry()
            assertNull(room.entry)
            assertNull(room.state.problem)
            room.writeOpinion(20, "Text of $failure")
            api.reject("setOpinion", failure)
            room.model.saveEntry()
            assertEquals(ProblemKind.UNCONFIRMED, room.state.problem?.kind)
            assertEquals(16, room.state.book?.opinion?.ratingQuarters)
            room.model.saveEntry()
            assertNull(room.entry)
            assertEquals(20, saved(id).opinion?.ratingQuarters)
            room.writeOpinion(16, "Text")
        }
        // The next load finds the line of a lost answer.
        for (text in listOf("Text", "Newer text")) {
            room.writeOpinion(24, "Text")
            api.lose("setOpinion")
            api.reject("getLibrary", noConnection)
            room.model.saveEntry()
            assertEquals(ProblemKind.UNCONFIRMED, room.state.problem?.kind)
            room.model.typeReview(text)
            room.store.refresh()
            assertNull(room.state.problem)
            assertEquals(text.takeIf { it != "Text" }, room.entry?.review)
            room.model.cancelEntry()
            server.library.setOpinion(id, OpinionRequest())
            room.store.refresh()
        }
    }

    @Test
    fun aBookOnTheCartHasNoOpinion() = runTest {
        val room = open(server.library.getLibrary().cart[0])
        assertFalse(room.state.offersOpinion)
        room.model.writeOpinion()
        assertNull(room.entry)
        assertEquals(ClientMessages.bookShelfFirst(), room.state.problem?.message)
        assertEquals(listOf("getLibrary"), api.calls)
    }

    // The private notes.

    private fun Room.writeNotes(text: String) {
        model.openNotes()
        model.typeNotes(text)
    }

    @Test
    fun writesChangesAndCrossesOutThePrivateNotes() = runTest {
        for (id in listOf(itemWith(BuiltInStatus.NOT_STARTED), readItem(), server.library.getLibrary().cart[0])) {
            val room = open(id)
            val calls = api.count("setPrivateNotes")
            assertNull(room.state.privateNotes)
            room.writeNotes(" Lent to Bob.\nAsk in May. ")
            assertEquals(NotesDraft(" Lent to Bob.\nAsk in May. ", null, null, isSaving = false), room.state.notesDraft)
            val gate = api.stop("setPrivateNotes")
            room.model.saveNotes()
            // The book has the text before the server answers.
            assertEquals("Lent to Bob.\nAsk in May.", room.state.privateNotes)
            assertTrue(room.state.notesDraft!!.isSaving)
            for (action in listOf(room.model::openNotes, room.model::saveNotes, room.model::cancelNotes, room.model::crossOutNotes)) {
                room.model.dismissProblem()
                action()
                assertEquals(ClientMessages.itemStillSaving(), room.state.problem?.message)
            }
            gate.complete(Unit)
            assertNull(room.state.notesDraft)
            assertNull(room.state.problem)
            assertEquals("Lent to Bob.\nAsk in May.", saved(id).privateNotes)

            room.model.openNotes()
            assertEquals("Lent to Bob.\nAsk in May.", room.state.notesDraft?.text)
            // Nothing changed, so nothing is sent.
            room.model.typeNotes("Lent to Bob.\nAsk in May. ")
            room.model.saveNotes()
            assertNull(room.state.notesDraft)
            assertEquals(calls + 1, api.count("setPrivateNotes"))
            room.writeNotes("Bob has it")
            room.model.saveNotes()
            assertEquals("Bob has it", saved(id).privateNotes)

            room.model.crossOutNotes()
            assertNull(room.state.notesDraft)
            assertNull(room.state.privateNotes)
            assertNull(saved(id).privateNotes)
            assertEquals(listOf("Bob has it"), room.state.crossedOutNotes.map { it.text })
            room.model.crossOutNotes()
            assertEquals(ProblemKind.NOT_FOUND, room.state.problem?.kind)
        }
    }

    @Test
    fun savingBlankPrivateNotesCrossesThemOut() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.writeNotes(" \n")
        room.model.saveNotes()
        assertNull(room.state.notesDraft)
        assertEquals(0, api.count("setPrivateNotes"))
        room.writeNotes("Text")
        room.model.saveNotes()
        room.writeNotes(" ")
        room.model.saveNotes()
        assertNull(room.state.privateNotes)
        assertNull(room.state.notesDraft)
        assertEquals(listOf("Text"), room.state.crossedOutNotes.map { it.text })
    }

    @Test
    fun checksTheLengthOfThePrivateNotes() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.writeNotes("a".repeat(LibraryLimits.PRIVATE_NOTES_MAX_LENGTH - 500))
        assertEquals(500, room.state.notesDraft?.remaining)
        room.model.typeNotes("a".repeat(LibraryLimits.PRIVATE_NOTES_MAX_LENGTH + 1))
        assertEquals(-1, room.state.notesDraft?.remaining)
        assertTrue(room.state.notesDraft?.problem != null)
        room.model.saveNotes()
        assertEquals(0, api.count("setPrivateNotes"))
        assertTrue(room.state.notesDraft != null)
        room.model.typeNotes("a".repeat(LibraryLimits.PRIVATE_NOTES_MAX_LENGTH))
        assertNull(room.state.notesDraft?.problem)
        room.model.saveNotes()
        assertEquals(LibraryLimits.PRIVATE_NOTES_MAX_LENGTH, saved(id).privateNotes?.length)
    }

    @Test
    fun aDraftOfThePrivateNotesStaysWithItsBook() = runTest {
        val (id, other) = items().map { it.id }
        val room = open(id)
        // Without a change, the draft goes away with the book.
        room.model.openNotes()
        room.model.putBack()
        room.model.pullOut(id)
        assertNull(room.state.notesDraft)

        // The notes and a line of the card are two drafts.
        room.writeNotes("Text")
        room.write("2020")
        room.model.pullOut(other)
        assertNull(room.state.notesDraft)
        room.model.typeNotes("Other")
        assertEquals(ClientMessages.itemNoNotes(), room.state.problem?.message)
        room.model.pullOut(id)
        assertEquals("Text" to "2020", room.state.notesDraft?.text to room.entry?.date)
        room.model.openNotes()
        assertEquals("Text", room.state.notesDraft?.text)
        room.model.cancelEntry()
        assertEquals("Text", room.state.notesDraft?.text)
        room.model.cancelNotes()
        assertNull(room.state.notesDraft)
        assertEquals(0, api.count("setPrivateNotes"))

        // The next reader doesn't see it.
        room.writeNotes("Text")
        drafts.clear()
        assertNull(room.state.notesDraft)
        room.model.putBack()
        room.model.openNotes()
        assertEquals(ClientMessages.bookNotOpen(), room.state.problem?.message)
    }

    @Test
    fun keepsThePrivateNotesAfterAFailure() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.writeNotes("Old")
        api.reject("setPrivateNotes", apiError(400, ApiErrorCode.BAD_REQUEST))
        room.model.saveNotes()
        assertEquals("Old", room.state.notesDraft?.text)
        assertEquals(ProblemKind.REJECTED, room.state.problem?.kind)
        assertNull(room.state.privateNotes)
        for (failure in failures) {
            // The server has the text, or it doesn't have it.
            api.lose("setPrivateNotes", failure)
            room.model.saveNotes()
            assertNull(room.state.notesDraft)
            assertNull(room.state.problem)
            room.writeNotes("New")
            api.reject("setPrivateNotes", failure)
            room.model.saveNotes()
            assertEquals(ProblemKind.UNCONFIRMED, room.state.problem?.kind)
            assertEquals("Old", room.state.privateNotes)
            room.model.saveNotes()
            assertNull(room.state.notesDraft)
            assertEquals("New", saved(id).privateNotes)
            room.writeNotes("Old")
        }
        // The next load finds the text of a lost answer.
        for (text in listOf("Text", "Newer text")) {
            room.writeNotes("Text")
            api.lose("setPrivateNotes")
            api.reject("getLibrary", noConnection)
            room.model.saveNotes()
            assertEquals(ProblemKind.UNCONFIRMED, room.state.problem?.kind)
            room.model.typeNotes(text)
            room.store.refresh()
            assertNull(room.state.problem)
            assertEquals(text.takeIf { it != "Text" }, room.state.notesDraft?.text)
            if (room.state.notesDraft != null) room.model.cancelNotes()
            server.library.setPrivateNotes(id, PrivateNotesRequest(text = null))
            room.store.refresh()
        }
    }

    /** After an unknown result, the user goes back to the first text. The server can have the other one. */
    @Test
    fun theFirstTextIsSentAgainAfterAnUnknownResult() = runTest {
        val id = readItem()
        val room = open(id)
        val read = saved(id).reads[0]
        server.library.setOpinion(id, OpinionRequest(20, "First"))
        server.library.setPrivateNotes(id, PrivateNotesRequest("First"))
        server.library.updateRead(read.id, UpdateReadRequest(ReadRequest("2001", 20, "First"), read.toRequest()))
        room.store.refresh()
        fun lose(name: String) {
            api.lose(name)
            api.reject("getLibrary", noConnection)
        }
        room.writeNotes("Second")
        lose("setPrivateNotes")
        room.model.saveNotes()
        assertEquals("Second", saved(id).privateNotes)
        room.model.typeNotes("First")
        room.model.saveNotes()
        assertEquals("First", saved(id).privateNotes)
        assertNull(room.state.notesDraft)

        for (open in listOf(room.model::writeOpinion, { room.model.editEntry(read.id) })) {
            suspend fun review() = saved(id).let { if (room.entry?.isOpinion != false) it.opinion?.review else it.reads.first { each -> each.id == read.id }.review }
            open()
            room.model.typeReview("Second")
            lose(if (room.entry!!.isOpinion) "setOpinion" else "updateRead")
            room.model.saveEntry()
            assertEquals("Second", review())
            room.model.typeReview("First")
            room.model.saveEntry()
            assertNull(room.entry)
        }
        assertEquals("First", saved(id).opinion?.review)
        assertEquals("First", saved(id).reads.first { it.id == read.id }.review)

        // The same for an empty text.
        val other = itemWith(BuiltInStatus.NOT_STARTED)
        room.model.pullOut(other)
        room.writeNotes("Second")
        lose("setPrivateNotes")
        room.model.saveNotes()
        room.model.typeNotes("")
        room.model.saveNotes()
        assertNull(room.state.problem)
        assertNull(room.state.notesDraft)
        assertNull(saved(other).privateNotes)
    }

    @Test
    fun aBookOnTheCartHasOnlyAFormat() = runTest {
        val id = server.library.getLibrary().cart[0]
        val room = open(id)
        assertEquals(ClientMessages.bookShelfFirst(), room.state.shelfOnlyReason)
        room.model.writeEntry()
        room.model.setStatus(StatusRef.BuiltIn(BuiltInStatus.FINISHED))
        assertNull(room.entry)
        assertEquals(listOf("getLibrary"), api.calls)
        room.model.setFormat(BookFormat.PAPER)
        assertEquals(BookFormat.PAPER, saved(id).format)
    }

    @Test
    fun setsTheStatusAndTheFormat() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        assertNull(room.state.shelfOnlyReason)
        val names = listOf("not-started", "in-progress", "finished").map { "client.book.status.$it" } + listOf("postponed", "dropped").map { "client.item.status.$it" }
        assertEquals(names + "Lent out", room.state.statuses.options.map { it.name?.id ?: it.ownName })
        assertEquals(ClientMessages.bookStatusNotStarted(), room.state.statuses.options.single { it.isSelected }.name)
        assertEquals(2, room.state.statuses.options.last().bookCount)
        val gate = api.stop("setStatus")
        room.model.setStatus(StatusRef.BuiltIn(BuiltInStatus.DROPPED))
        assertEquals(Ribbon.BuiltIn(BuiltInStatus.DROPPED), room.state.book?.ribbon)
        gate.complete(Unit)
        room.model.setStatus(StatusRef.BuiltIn(BuiltInStatus.DROPPED))
        room.model.setStatus(StatusRef.Custom("unknown"))
        assertEquals(1, api.count("setStatus"))
        room.model.setStatus(StatusRef.Custom("status-lent"))
        assertEquals(StatusRef.Custom("status-lent"), saved(id).status)

        room.model.setFormat(BookFormat.AUDIOBOOK)
        assertEquals(BookFormat.AUDIOBOOK, room.state.book?.format)
        room.model.setFormat(null)
        room.model.setFormat(null)
        assertNull(saved(id).format)
        assertEquals(2, api.count("setFormat"))
    }

    /** The slip about the failure stays until the user answers it, and its "Try again" does the same action. */
    @Test
    fun aFailedActionCanBeTriedAgain() = runTest {
        val id = readItem()
        val room = open(id)
        val read = saved(id).reads[0].id
        val format = BookFormat.entries.first { it != saved(id).format }
        val actions = listOf<Triple<String, () -> Unit, suspend () -> Boolean>>(
            Triple("setStatus", { room.model.setStatus(StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED)) }) { saved(id).status == StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED) },
            Triple("setFormat", { room.model.setFormat(format) }) { saved(id).format == format },
            Triple("crossOutRead", { room.model.crossOut(read) }) { saved(id).reads.none { it.id == read } },
            Triple("restoreLine", { room.model.writeAgain(room.lines.first().id) }) { saved(id).reads.size == 2 },
            Triple("setPrivateNotes", { room.writeNotes("For me"); room.model.saveNotes() }) { saved(id).privateNotes == "For me" },
            Triple("addRead", { room.write("2015"); room.model.saveEntry() }) { saved(id).reads.size == 3 },
        )
        for ((call, act, isSaved) in actions) {
            repeat(2) { api.reject(call, apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE)); if (it == 0) act() else room.model.tryAgain() }
            assertTrue(room.state.canTryAgain, call)
            assertFalse(isSaved(), call)
            room.model.tryAgain()
            assertNull(room.state.problem, call)
            assertFalse(room.state.canTryAgain, call)
            assertTrue(isSaved(), call)
        }
    }

    /** The reader can be in the next room when the save fails. The failure waits in the room of the book. */
    @Test
    fun aFailedActionBelongsToItsRoom() = runTest {
        val id = readItem()
        val books = open(id)
        val films = Room(this, LibraryStore(InMemoryGateway(openWings = setOf(Wing.VIDEO)).library(Wing.VIDEO))).apply { store.load() }
        val format = BookFormat.entries.first { it != saved(id).format }
        api.reject("setFormat", noConnection)
        books.model.setFormat(format)
        assertTrue(books.state.canTryAgain)
        assertNull(films.state.problem)
        films.model.tryAgain()
        films.model.putBack()
        assertTrue(books.state.canTryAgain)
        books.model.tryAgain()
        assertNull(books.state.problem)
        assertEquals(format, saved(id).format)
    }

    /** The text waits on the card, and it is there again after the book left the crate. */
    @Test
    fun aBookThatAnotherDeviceCratedClosesAndSaysWhy() = runTest {
        // The room hears of it from a failed save, or when the reader comes back to the page.
        for (isSaving in listOf(true, false)) {
            val id = readItem()
            val from = saved(id).place
            val room = open(id)
            room.write("2015", review = "Too late")
            server.library.putInCrate(id, crateIds())
            if (isSaving) room.model.saveEntry() else room.store.refresh()
            assertNull(room.state.book)
            assertEquals("client.book.crated-with-text", room.state.whyClosed?.id)
            assertFalse(room.state.canTryAgain)
            room.model.dismissProblem()
            assertNull(room.state.problem)
            assertNull(room.state.whyClosed)

            server.library.moveItem(id, ItemTarget(from, 0))
            room.store.refresh()
            room.model.pullOut(id)
            assertNull(room.state.problem)
            assertEquals("Too late", room.entry?.review)
            room.model.cancelEntry()
        }
    }

    @Test
    fun aBookThatAnotherDeviceGaveAwayClosesAndSaysWhy() = runTest {
        for (isSaving in listOf(true, false)) {
            val id = readItem()
            val room = open(id)
            room.write("2015", review = "Too late")
            server.library.deleteItem(id)
            if (isSaving) room.model.saveEntry() else room.store.refresh()
            assertNull(room.state.book)
            assertEquals("client.book.given-away-elsewhere", room.state.whyClosed?.id)
            room.model.dismissProblem()
        }
        val room = open(items().first().id)
        server.library.putInCrate(items().first().id, crateIds())
        room.store.refresh()
        assertEquals("client.book.crated-elsewhere", room.state.whyClosed?.id)
    }

    /** The library of the next reader doesn't have the open book either, and that is no news about the book. */
    @Test
    fun theBookOfAnotherReaderClosesWithoutAReason() = runTest {
        val room = open(readItem())
        drafts.clear()
        server.library.deleteItem(readItem())
        room.store.refresh()
        assertNull(room.state.book)
        assertNull(room.state.problem)
        assertNull(room.state.whyClosed)
    }

    @Test
    fun aRefusalHasNoSecondTry() = runTest {
        val id = readItem()
        val room = open(id)
        api.reject("crossOutRead", apiError(429, ApiErrorCode.CROSSED_OUT_LIMIT))
        room.model.crossOut(saved(id).reads[0].id)
        assertNotNull(room.state.problem)
        assertFalse(room.state.canTryAgain)
        api.reject("setFormat", noConnection)
        room.model.setFormat(BookFormat.entries.first { it != saved(id).format })
        assertTrue(room.state.canTryAgain)
        room.model.dismissProblem()
        room.model.tryAgain()
        assertEquals(1, api.count("setFormat"))
    }

    /** The server saved the first try, and nobody knew it. A second line would be wrong. */
    @Test
    fun aSavedActionIsNotSentAgain() = runTest {
        val id = readItem()
        val room = open(id)
        api.lose("crossOutRead")
        api.reject("getLibrary", noConnection)
        room.model.crossOut(saved(id).reads[0].id)
        assertEquals(ProblemKind.UNCONFIRMED, room.state.problem?.kind)
        room.model.tryAgain()
        assertNull(room.state.problem)
        assertEquals(1, api.count("crossOutRead"))
        assertEquals(1, room.lines.size)

        room.loseEntry()
        room.model.tryAgain()
        assertNull(room.entry)
        assertNull(room.state.problem)
        assertEquals(1, api.count("addRead"))
    }

    @Test
    fun rollsBackTheStatusAndTheFormat() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        api.reject("setStatus", apiError(429, ApiErrorCode.TOO_MANY_REQUESTS))
        room.model.setStatus(StatusRef.BuiltIn(BuiltInStatus.FINISHED))
        assertEquals(Ribbon.BuiltIn(BuiltInStatus.NOT_STARTED), room.state.book?.ribbon)
        assertNotNull(room.state.problem)
        room.model.dismissProblem()
        assertNull(room.state.problem)
        api.reject("setFormat", noConnection)
        room.model.setFormat(BookFormat.PAPER)
        assertNull(room.state.book?.format)
        assertEquals(ProblemKind.UNCONFIRMED, room.state.problem?.kind)
        api.lose("setFormat", unreadable)
        room.model.setFormat(BookFormat.PAPER)
        assertEquals(BookFormat.PAPER, room.state.book?.format)
        assertNull(room.state.problem)
    }

    @Test
    fun createsAStatusForTheOpenBook() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.model.writeStatus()
        val color = room.state.statuses.draft!!.color
        assertNull(room.state.statuses.draft?.nameProblem)
        room.model.saveStatus()
        assertNotNull(room.state.statuses.draft?.nameProblem)
        room.model.typeStatusName("a".repeat(31))
        assertNotNull(room.state.statuses.draft?.nameProblem)
        room.model.typeStatusName(" Borrowed ")
        room.model.chooseStatusColor("red")
        room.model.saveStatus()
        assertNotNull(room.state.statuses.draft?.colorProblem)
        room.model.chooseStatusColor(color)
        val gate = api.stop("createCustomStatus")
        room.model.saveStatus()
        assertTrue(room.state.statuses.draft!!.isSaving)
        room.model.typeStatusName("x")
        room.model.cancelStatus()
        room.model.saveStatus()
        gate.complete(Unit)
        assertNull(room.state.statuses.draft)
        assertEquals("Borrowed", room.state.statuses.options.single { it.isSelected }.ownName)
        assertEquals(StatusRef.Custom(server.library.getLibrary().customStatuses.last().id), saved(id).status)
        assertEquals(1, api.count("createCustomStatus"))
        room.model.writeStatus()
        assertNotEquals(color, room.state.statuses.draft?.color)
    }

    @Test
    fun keepsTheStatusDraftAfterAFailure() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.model.writeStatus()
        room.model.typeStatusName("Borrowed")
        api.reject("createCustomStatus", noConnection)
        room.model.saveStatus()
        assertEquals("Borrowed", room.state.statuses.draft?.name)
        assertEquals(ProblemKind.UNCONFIRMED, room.state.problem?.kind)
        api.lose("createCustomStatus")
        room.model.saveStatus()
        assertNull(room.state.statuses.draft)
        assertEquals("Borrowed", room.state.statuses.options.single { it.isSelected }.ownName)
        assertEquals(2, server.library.getLibrary().customStatuses.size)
    }

    @Test
    fun aRetryNeverCreatesASecondStatus() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        fun lose(name: String) {
            room.model.writeStatus()
            room.model.typeStatusName(name)
            api.lose("createCustomStatus")
            api.reject("getLibrary", noConnection)
            room.model.saveStatus()
            assertEquals(name, room.state.statuses.draft?.name)
        }
        lose("One")
        api.reject("getLibrary", noConnection)
        room.model.saveStatus()
        assertEquals(1, api.count("createCustomStatus"))
        room.model.saveStatus()
        assertNull(room.state.statuses.draft)
        assertEquals("One", room.state.statuses.options.single { it.isSelected }.ownName)

        lose("Two")
        room.store.refresh()
        assertNull(room.state.statuses.draft)
        assertNull(room.state.problem)
        assertEquals("Two", room.state.statuses.options.single { it.isSelected }.ownName)

        lose("Three")
        room.model.typeStatusName("Four")
        room.model.saveStatus()
        assertEquals("Four", room.state.statuses.options.single { it.isSelected }.ownName)
        assertEquals(listOf("Lent out", "One", "Two", "Four"), server.library.getLibrary().customStatuses.map { it.name })
        assertEquals(3, api.count("createCustomStatus"))
    }

    @Test
    fun aStatusIsCreatedWithoutItsViewModel() = runTest {
        val id = itemWith(BuiltInStatus.NOT_STARTED)
        val room = open(id)
        room.model.writeStatus()
        room.model.typeStatusName("Borrowed")
        val gate = api.stop("createCustomStatus")
        room.model.saveStatus()
        room.model.close()
        gate.complete(Unit)
        val next = Room(this, room.store)
        next.model.pullOut(id)
        assertNull(next.state.statuses.draft)
        assertEquals("Borrowed", next.state.statuses.options.single { it.isSelected }.ownName)
    }

    @Test
    fun limitsTheNumberOfStatuses() = runTest {
        repeat(LibraryLimits.MAX_CUSTOM_STATUSES - 1) { server.library.createCustomStatus(CustomStatusRequest("S$it", "#112233")) }
        val room = open(itemWith(BuiltInStatus.NOT_STARTED))
        assertEquals(ClientMessages.bookStatusLimit(LibraryLimits.MAX_CUSTOM_STATUSES), room.state.statuses.limitReason)
        room.model.writeStatus()
        assertNull(room.state.statuses.draft)
        room.model.editStatus("status-lent")
        assertNotNull(room.state.statuses.draft)
    }

    @Test
    fun changesAndRemovesAStatus() = runTest {
        val id = items().first { it.status == StatusRef.Custom("status-lent") }.id
        val room = open(id)
        room.model.editStatus("status-lent")
        assertEquals("Lent out", room.state.statuses.draft?.name)
        room.model.typeStatusName("Lent")
        room.model.chooseStatusColor("#AABBCC")
        room.model.saveStatus()
        assertEquals("Lent", (room.state.book?.ribbon as Ribbon.Custom).name)
        assertEquals("#aabbcc", server.library.getLibrary().customStatuses.single().color)

        room.model.editStatus("status-lent")
        room.model.removeStatus("status-lent", BuiltInStatus.POSTPONED)
        assertNull(room.state.statuses.draft)
        assertEquals(Ribbon.BuiltIn(BuiltInStatus.POSTPONED), room.state.book?.ribbon)
        assertEquals(5, room.state.statuses.options.size)
        assertEquals(StatusRef.BuiltIn(BuiltInStatus.POSTPONED), saved(id).status)
        assertEquals("Lent", server.library.getLibrary().cutStatuses.single().name)
        room.model.removeStatus("status-lent")
    }

    @Test
    fun leavingTheDateFieldAfterASaveIsNoProblem() = runTest {
        val room = open(itemWith(BuiltInStatus.NOT_STARTED))
        room.write("2015")
        val gate = api.stop("addRead")
        room.model.saveEntry()
        room.model.finishDate()
        assertNull(room.state.problem)
        gate.complete(Unit)
        room.model.finishDate()
        assertNull(room.state.problem)
        room.model.typeDate("2016")
        assertEquals(ClientMessages.itemNoLine(), room.state.problem?.message)
        room.model.typeStatusName("x")
        assertEquals(ClientMessages.itemNoStatus(), room.state.problem?.message)
        room.model.putBack()
        room.model.finishDate()
        assertNull(room.state.problem)
        room.model.typeDate("2016")
        assertEquals(ClientMessages.bookNotOpen(), room.state.problem?.message)
    }

    @Test
    fun aReloadDoesNotMoveTheUserToAnotherLine() = runTest {
        val id = readItem()
        val room = open(id)
        room.loseEntry()
        room.model.typeReview("Second text")
        val other = saved(id).reads.first { it.review != "First text" }
        room.model.editEntry(other.id)
        room.model.typeReview("I type here")
        room.store.refresh()
        assertEquals(other.id, room.entry?.readId)
        assertEquals("I type here", room.entry?.review)
        // The other text is a change of the saved line now.
        val first = saved(id).reads.first { it.review == "First text" }
        room.model.editEntry(first.id)
        assertEquals("Second text", room.entry?.review)
    }
}
