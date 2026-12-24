package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.BookRead
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.client.unreadable
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.toWords
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlin.random.Random
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class OpenBookViewModelTest {
    private val server = InMemoryGateway()
    private val api = FaultyGateway(server)
    private lateinit var drafts: Drafts

    private inner class Room(scope: TestScope, val store: LibraryStore = LibraryStore(api.library), order: DateOrder = DateOrder.DAY_FIRST) {
        private val dispatcher = UnconfinedTestDispatcher(scope.testScheduler)
        val undo = UndoStore(store, dispatcher)
        val model = OpenBookViewModel(store, undo, drafts, order, server.sharing, dispatcher).apply { subscribe {} }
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

    private suspend fun readItem() = items().first { it.reads.size == 2 }.id

    private suspend fun TestScope.open(itemId: String) = room().apply {
        store.load()
        model.pullOut(itemId)
    }

    private val failures: List<GatewayException> =
        listOf(noConnection, unreadable, apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))

    @Test
    fun addsARead() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
        val room = open(id)
        room.write("march 2015", 35, " Good. ")
        assertEquals("March 2015", room.entry?.understoodDate)
        val gate = api.stop("addRead")
        room.model.saveEntry()

        // The card and the ribbon change before the server answers.
        assertTrue(room.entry!!.isSaving)
        assertEquals("2015-03", room.state.book?.latestRead?.date)
        assertEquals(Ribbon.BuiltIn(BuiltInStatus.READ), room.state.book?.ribbon)
        room.model.typeDate("2016")
        room.model.saveEntry()
        room.model.cancelEntry()
        room.model.editEntry(UNSAVED_READ_ID)
        room.model.removeEntry(UNSAVED_READ_ID)
        assertEquals("march 2015", room.entry?.date)
        assertEquals(Messages.STILL_SAVING, room.state.problem?.text)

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
        for (status in listOf(BuiltInStatus.READING, BuiltInStatus.POSTPONED)) {
            val room = open(itemWith(status))
            room.write("2015")
            api.stop("addRead").let { gate ->
                room.model.saveEntry()
                val expected = if (status == BuiltInStatus.READING) BuiltInStatus.READ else status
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
        val id = itemWith(BuiltInStatus.UNREAD)
        val room = open(id)
        room.model.writeEntry("22 December 2026")
        room.model.typeDate("")
        room.model.saveEntry()
        assertNull(room.entry)
        val read = saved(id).reads.single()
        assertEquals(BookRead(read.id), read)
        assertEquals(StatusRef.BuiltIn(BuiltInStatus.READ), saved(id).status)
    }

    @Test
    fun readsADateInTheOrderOfTheLocale() = runTest {
        for ((order, date) in mapOf(DateOrder.DAY_FIRST to "2015-04-03", DateOrder.MONTH_FIRST to "2015-03-04")) {
            val id = itemWith(BuiltInStatus.UNREAD)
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
        val id = itemWith(BuiltInStatus.UNREAD)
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
        val room = open(itemWith(BuiltInStatus.UNREAD))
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
        val id = itemWith(BuiltInStatus.UNREAD)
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
        val id = itemWith(BuiltInStatus.UNREAD)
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
        val id = itemWith(BuiltInStatus.UNREAD)
        val room = open(id)
        room.write("2015", 20, "Text")
        api.reject("addRead", apiError(400, ApiErrorCode.BAD_REQUEST))
        room.model.saveEntry()
        assertEquals("Text", room.entry?.review)
        assertFalse(room.entry!!.isSaving)
        assertEquals(ProblemKind.REJECTED, room.state.problem?.kind)
        assertEquals(emptyList(), room.state.book?.reads)
        assertEquals(Ribbon.BuiltIn(BuiltInStatus.UNREAD), room.state.book?.ribbon)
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
        val room = open(itemWith(BuiltInStatus.UNREAD))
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
        val room = open(itemWith(BuiltInStatus.UNREAD))
        room.loseEntry()
        room.store.refresh()
        assertNull(room.entry)
        assertNull(room.state.problem)
        assertEquals(1, room.state.book?.reads?.size)
    }

    @Test
    fun aNewTextAfterALostAnswerChangesTheSavedLine() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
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
        val id = itemWith(BuiltInStatus.UNREAD)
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
        val id = itemWith(BuiltInStatus.UNREAD)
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
        val first = itemWith(BuiltInStatus.UNREAD)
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
        server.library.deleteRead(read.id)
        room.store.refresh()
        assertEquals("Changed line", room.entry?.review)
        assertEquals(Messages.READ_REMOVED_ELSEWHERE, room.state.problem?.text)
        room.model.saveEntry()
        assertNull(room.entry)
        room.model.writeEntry()
        assertEquals("New line", room.entry?.review)
        room.model.saveEntry()
        assertEquals(setOf("New line", "Changed line"), saved(id).reads.mapNotNull { it.review }.toSet() - "Slow at the start, then impossible to put down.")
    }

    @Test
    fun anIgnoredActionHasAReason() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
        val room = open(id)
        val actions = listOf<OpenBookViewModel.() -> Unit>(
            { typeDate("2015") }, { saveEntry() }, { cancelEntry() }, { typeReview("x") }, { stampRating(41) },
            { editEntry("unknown") }, { removeEntry("unknown") }, { setStatus(StatusRef.Custom("unknown")) },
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
        val id = itemWith(BuiltInStatus.UNREAD)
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
        val first = itemWith(BuiltInStatus.UNREAD)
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
        val id = itemWith(BuiltInStatus.UNREAD)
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
        server.library.deleteRead(read.id)
        room.model.saveEntry()
        assertNull(room.entry?.readId)
        assertEquals("My long text", room.entry?.review)
        assertEquals(Messages.READ_REMOVED_ELSEWHERE, room.state.problem?.text)
        room.model.saveEntry()
        assertEquals("My long text", saved(id).reads[0].review)
    }

    @Test
    fun removesALineWithUndo() = runTest {
        val id = readItem()
        val room = open(id)
        val reads = saved(id).reads
        room.model.editEntry(reads[0].id)
        room.model.removeEntry(reads[0].id)
        assertNull(room.entry)
        assertEquals(reads.drop(1), room.state.book?.reads)
        assertEquals(RemovedKind.READ, room.undo.state.value.slip?.removed)
        room.undo.undo()
        assertEquals(reads, room.state.book?.reads)
        room.model.removeEntry(reads[0].id)
        room.undo.finish()
        assertEquals(reads.drop(1), saved(id).reads)
        room.model.removeEntry("unknown")
        assertNull(room.undo.state.value.slip)
    }

    // The line "Not finished".

    private fun Room.writeOpinion(quarters: Int?, review: String = "") {
        model.writeOpinion()
        model.stampRating(quarters)
        model.typeReview(review)
    }

    @Test
    fun writesChangesAndErasesTheOpinion() = runTest {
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
        room.model.removeOpinion()
        assertEquals(Messages.STILL_SAVING, room.state.problem?.text)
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
        room.model.removeOpinion()
        assertNull(room.entry)
        assertNull(room.state.book?.opinion)
        assertTrue(room.state.offersOpinion)
        assertEquals(RemovedKind.OPINION, room.undo.state.value.slip?.removed)
        room.undo.undo()
        assertEquals(Opinion(review = "Too slow."), room.state.book?.opinion)
        assertEquals(2, api.count("setOpinion"))
        room.model.removeOpinion()
        room.undo.finish()
        assertNull(saved(id).opinion)
        room.model.removeOpinion()
        assertEquals(ProblemKind.NOT_FOUND, room.state.problem?.kind)
        assertNull(room.undo.state.value.slip)
    }

    /** An empty line isn't an opinion. For a saved one, the user gets the slip to undo it. */
    @Test
    fun savingAnEmptyOpinionErasesIt() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
        val room = open(id)
        room.writeOpinion(null, " ")
        room.model.saveEntry()
        assertNull(room.entry)
        assertNull(room.undo.state.value.slip)
        assertEquals(0, api.count("setOpinion"))
        room.writeOpinion(16)
        room.model.saveEntry()
        room.writeOpinion(null)
        room.model.saveEntry()
        assertNull(room.entry)
        assertNull(room.state.book?.opinion)
        room.undo.undo()
        assertEquals(Opinion(16), room.state.book?.opinion)
        assertEquals(Opinion(16), saved(id).opinion)
    }

    @Test
    fun aNewOpinionWithoutAnyTextGoesAway() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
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
        val id = itemWith(BuiltInStatus.UNREAD)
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
        room.model.removeOpinion()
        room.undo.finish()
        // The card offers this line only for a book without a read.
        assertFalse(room.state.offersOpinion)
        assertNull(saved(id).opinion)
        assertEquals(2, saved(id).reads.size)
    }

    @Test
    fun keepsTheOpinionAfterAFailure() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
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
        assertEquals(Messages.PUT_ON_SHELF_FIRST, room.state.problem?.text)
        assertEquals(listOf("getLibrary"), api.calls)
    }

    // The private notes.

    private fun Room.writeNotes(text: String) {
        model.openNotes()
        model.typeNotes(text)
    }

    @Test
    fun writesChangesAndErasesThePrivateNotes() = runTest {
        for (id in listOf(itemWith(BuiltInStatus.UNREAD), readItem(), server.library.getLibrary().cart[0])) {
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
            for (action in listOf(room.model::openNotes, room.model::saveNotes, room.model::cancelNotes, room.model::removeNotes)) {
                room.model.dismissProblem()
                action()
                assertEquals(Messages.STILL_SAVING, room.state.problem?.text)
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

            room.model.openNotes()
            room.model.removeNotes()
            assertNull(room.state.notesDraft)
            assertNull(room.state.privateNotes)
            assertEquals(RemovedKind.NOTES to Messages.REMOVED_NOTES, room.undo.state.value.slip?.let { it.removed to it.text })
            room.undo.undo()
            assertEquals("Bob has it", room.state.privateNotes)
            assertEquals(calls + 2, api.count("setPrivateNotes"))
            room.model.removeNotes()
            room.undo.finish()
            assertNull(saved(id).privateNotes)
            room.model.removeNotes()
            assertEquals(ProblemKind.NOT_FOUND, room.state.problem?.kind)
            assertNull(room.undo.state.value.slip)
        }
    }

    /** For saved notes, the user gets the slip to undo it. */
    @Test
    fun savingBlankPrivateNotesErasesThem() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
        val room = open(id)
        room.writeNotes(" \n")
        room.model.saveNotes()
        assertNull(room.state.notesDraft)
        assertNull(room.undo.state.value.slip)
        assertEquals(0, api.count("setPrivateNotes"))
        room.writeNotes("Text")
        room.model.saveNotes()
        room.writeNotes(" ")
        room.model.saveNotes()
        assertNull(room.state.privateNotes)
        room.undo.undo()
        assertEquals("Text", room.state.privateNotes)
        assertEquals("Text", saved(id).privateNotes)
    }

    @Test
    fun checksTheLengthOfThePrivateNotes() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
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
        assertEquals(Messages.NO_OPEN_NOTES, room.state.problem?.text)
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
        assertEquals(Messages.NO_OPEN_BOOK, room.state.problem?.text)
    }

    @Test
    fun keepsThePrivateNotesAfterAFailure() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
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

    // An undo while a form is open.

    private val Room.slip get() = undo.state.value.slip

    /** The user removed the text, started a new form, and wrote nothing in it. */
    @Test
    fun anUndoClosesAnUntouchedForm() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
        val room = open(id)
        room.writeNotes("Old note")
        room.model.saveNotes()
        room.model.removeNotes()
        room.model.openNotes()
        assertEquals("", room.state.notesDraft?.text)
        room.undo.undo()
        assertNull(room.state.notesDraft)
        assertEquals("Old note", room.state.privateNotes)

        room.writeOpinion(20, "Old review")
        room.model.saveEntry()
        room.model.removeOpinion()
        room.model.writeOpinion()
        // The form of the note is about another text.
        room.model.openNotes()
        room.undo.undo()
        assertNull(room.entry)
        assertEquals("Old note", room.state.notesDraft?.text)
        assertEquals(Opinion(20, "Old review"), room.state.book?.opinion)
        room.model.cancelNotes()

        room.write("2020", 36, "Old read")
        room.model.saveEntry()
        val reads = saved(id).reads
        room.model.removeEntry(reads.single().id)
        room.model.writeEntry("24 December 2026")
        room.undo.undo()
        assertNull(room.entry)
        assertEquals(reads, room.state.book?.reads)
        // A line of a read that the user wrote stays, and it replaces nothing.
        room.model.removeEntry(reads.single().id)
        room.write("2021", review = "New read")
        room.undo.undo()
        assertEquals("New read", room.entry?.review)
        room.model.saveEntry()
        assertNull(room.slip)
        assertEquals(setOf("Old read", "New read"), saved(id).reads.map { it.review }.toSet())
    }

    @Test
    fun aSaveAfterAnUndoKeepsBothNotes() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
        val room = open(id)
        room.writeNotes("Old note")
        room.model.saveNotes()
        assertNull(room.slip)
        room.model.removeNotes()
        room.writeNotes("x")
        room.undo.undo()
        assertEquals("x" to "Old note", room.state.notesDraft?.text to room.state.privateNotes)

        repeat(2) {
            room.model.saveNotes()
            // The server has the new text at once.
            assertEquals("x", saved(id).privateNotes)
            assertNull(room.state.notesDraft)
            assertEquals(RemovedKind.NOTES to Messages.REPLACED_NOTES, room.slip?.let { it.removed to it.text })
            room.undo.undo()
            assertEquals("Old note", saved(id).privateNotes)
            assertEquals("x" to "Old note", room.state.notesDraft?.text to room.state.privateNotes)
            assertNull(room.slip)
        }

        // A form with text of the user stays as it is.
        room.model.saveNotes()
        room.writeNotes("x and more")
        room.undo.undo()
        assertEquals("x and more", room.state.notesDraft?.text)
        assertEquals("Old note", saved(id).privateNotes)

        // The next change ends the time to undo, so an undo never replaces a newer text.
        room.model.saveNotes()
        assertNotNull(room.slip)
        room.writeNotes("Newest")
        room.model.saveNotes()
        assertNull(room.slip)
        room.undo.undo()
        assertEquals("Newest", saved(id).privateNotes)
    }

    @Test
    fun aSaveAfterAnUndoKeepsBothOpinions() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
        val room = open(id)
        room.writeOpinion(20, "Old review")
        room.model.saveEntry()
        room.model.removeOpinion()
        room.writeOpinion(null, "x")
        room.undo.undo()
        assertEquals("x" to Opinion(20, "Old review"), room.entry?.review to room.state.book?.opinion)
        room.model.saveEntry()
        assertEquals(Opinion(review = "x"), saved(id).opinion)
        assertEquals(RemovedKind.OPINION to Messages.REPLACED_READ, room.slip?.let { it.removed to it.text })
        room.undo.undo()
        assertEquals(Opinion(20, "Old review"), saved(id).opinion)
        assertEquals(true to "x", room.entry?.let { it.isOpinion to it.review })
        // An empty form removes the opinion, and that has an undo too.
        room.model.typeReview("")
        room.model.saveEntry()
        room.undo.undo()
        assertEquals(Opinion(20, "Old review"), room.state.book?.opinion)
    }

    /** The form shows an older text, so the user doesn't know what the save replaces. */
    @Test
    fun aSaveOverATextOfAnotherDeviceHasAnUndo() = runTest {
        val id = readItem()
        val room = open(id)
        val read = saved(id).reads[0]
        room.model.editEntry(read.id)
        room.model.typeReview("Mine")
        val theirs = ReadRequest("2001", 12, "Theirs")
        server.library.updateRead(read.id, theirs)
        room.store.refresh()
        assertEquals("Mine", room.entry?.review)
        room.model.saveEntry()
        assertEquals("Mine", saved(id).reads.first { it.id == read.id }.review)
        assertEquals(RemovedKind.READ to Messages.REPLACED_READ, room.slip?.let { it.removed to it.text })
        room.undo.undo()
        assertEquals(theirs, saved(id).reads.first { it.id == read.id }.toRequest())
        assertEquals(read.id to "Mine", room.entry?.let { it.readId to it.review })

        // The form showed this text, so its save needs no undo.
        room.model.cancelEntry()
        room.model.editEntry(read.id)
        room.model.typeReview("Mine again")
        room.model.saveEntry()
        assertNull(room.slip)
    }

    @Test
    fun aFailedUndoOfASaveCanStartAgain() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
        val room = open(id)
        room.model.openNotes()
        room.model.typeNotes("Mine")
        server.library.setPrivateNotes(id, PrivateNotesRequest("Theirs"))
        room.store.refresh()
        room.model.saveNotes()
        api.reject("setPrivateNotes", noConnection)
        room.undo.undo()
        assertNotNull(room.undo.state.value.problem)
        assertEquals("Mine", saved(id).privateNotes)
        assertNull(room.state.notesDraft)
        assertNotNull(room.slip)
        room.undo.undo()
        assertEquals("Theirs", saved(id).privateNotes)
        assertEquals("Mine", room.state.notesDraft?.text)
        assertNull(room.slip)
    }

    /** The server has the new text, but its answer is lost. The next load finds it. */
    @Test
    fun aLateResultOfASaveHasItsUndoToo() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
        val room = open(id)
        for (isNote in listOf(true, false)) {
            room.model.openNotes()
            room.model.typeNotes("Mine")
            room.writeOpinion(null, "Mine")
            if (isNote) server.library.setPrivateNotes(id, PrivateNotesRequest("Theirs")) else server.library.setOpinion(id, OpinionRequest(8, "Theirs"))
            room.store.refresh()
            api.lose(if (isNote) "setPrivateNotes" else "setOpinion")
            api.reject("getLibrary", noConnection)
            if (isNote) room.model.saveNotes() else room.model.saveEntry()
            assertEquals(ProblemKind.UNCONFIRMED, room.state.problem?.kind)
            assertNull(room.slip)
            room.store.refresh()
            assertNotNull(room.slip)
            room.undo.undo()
            assertEquals("Theirs", saved(id).let { if (isNote) it.privateNotes else it.opinion?.review })
            assertEquals("Mine", if (isNote) room.state.notesDraft?.text else room.entry?.review)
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
        server.library.updateRead(read.id, ReadRequest("2001", 20, "First"))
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
        val other = itemWith(BuiltInStatus.UNREAD)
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
        assertEquals(Messages.PUT_ON_SHELF_FIRST, room.state.shelfOnlyReason)
        room.model.writeEntry()
        room.model.setStatus(StatusRef.BuiltIn(BuiltInStatus.READ))
        assertNull(room.entry)
        assertEquals(listOf("getLibrary"), api.calls)
        room.model.setFormat(BookFormat.PAPER)
        assertEquals(BookFormat.PAPER, saved(id).format)
    }

    @Test
    fun setsTheStatusAndTheFormat() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
        val room = open(id)
        assertNull(room.state.shelfOnlyReason)
        assertEquals(listOf("Unread", "Reading", "Read", "Postponed", "Dropped", "Lent out"), room.state.statuses.options.map { it.name })
        assertEquals("Unread", room.state.statuses.options.single { it.isSelected }.name)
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

    @Test
    fun rollsBackTheStatusAndTheFormat() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
        val room = open(id)
        api.reject("setStatus", apiError(429, ApiErrorCode.TOO_MANY_REQUESTS))
        room.model.setStatus(StatusRef.BuiltIn(BuiltInStatus.READ))
        assertEquals(Ribbon.BuiltIn(BuiltInStatus.UNREAD), room.state.book?.ribbon)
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
        val id = itemWith(BuiltInStatus.UNREAD)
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
        assertEquals("Borrowed", room.state.statuses.options.single { it.isSelected }.name)
        assertEquals(StatusRef.Custom(server.library.getLibrary().customStatuses.last().id), saved(id).status)
        assertEquals(1, api.count("createCustomStatus"))
        room.model.writeStatus()
        assertNotEquals(color, room.state.statuses.draft?.color)
    }

    @Test
    fun keepsTheStatusDraftAfterAFailure() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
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
        assertEquals("Borrowed", room.state.statuses.options.single { it.isSelected }.name)
        assertEquals(2, server.library.getLibrary().customStatuses.size)
    }

    @Test
    fun aRetryNeverCreatesASecondStatus() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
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
        assertEquals("One", room.state.statuses.options.single { it.isSelected }.name)

        lose("Two")
        room.store.refresh()
        assertNull(room.state.statuses.draft)
        assertNull(room.state.problem)
        assertEquals("Two", room.state.statuses.options.single { it.isSelected }.name)

        lose("Three")
        room.model.typeStatusName("Four")
        room.model.saveStatus()
        assertEquals("Four", room.state.statuses.options.single { it.isSelected }.name)
        assertEquals(listOf("Lent out", "One", "Two", "Four"), server.library.getLibrary().customStatuses.map { it.name })
        assertEquals(3, api.count("createCustomStatus"))
    }

    @Test
    fun aStatusIsCreatedWithoutItsViewModel() = runTest {
        val id = itemWith(BuiltInStatus.UNREAD)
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
        assertEquals("Borrowed", next.state.statuses.options.single { it.isSelected }.name)
    }

    @Test
    fun limitsTheNumberOfStatuses() = runTest {
        repeat(LibraryLimits.MAX_CUSTOM_STATUSES - 1) { server.library.createCustomStatus(CustomStatusRequest("S$it", "#112233")) }
        val room = open(itemWith(BuiltInStatus.UNREAD))
        assertEquals(Messages.STATUS_LIMIT, room.state.statuses.limitReason)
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
        room.undo.undo()
        assertEquals("Lent", (room.state.book?.ribbon as Ribbon.Custom).name)
        room.model.removeStatus("status-lent", BuiltInStatus.POSTPONED)
        room.undo.finish()
        assertEquals(StatusRef.BuiltIn(BuiltInStatus.POSTPONED), saved(id).status)
        room.model.removeStatus("status-lent")
        assertNull(room.undo.state.value.slip)
    }

    @Test
    fun leavingTheDateFieldAfterASaveIsNoProblem() = runTest {
        val room = open(itemWith(BuiltInStatus.UNREAD))
        room.write("2015")
        val gate = api.stop("addRead")
        room.model.saveEntry()
        room.model.finishDate()
        assertNull(room.state.problem)
        gate.complete(Unit)
        room.model.finishDate()
        assertNull(room.state.problem)
        room.model.typeDate("2016")
        assertEquals(Messages.NO_OPEN_LINE, room.state.problem?.text)
        room.model.typeStatusName("x")
        assertEquals(Messages.NO_OPEN_STATUS, room.state.problem?.text)
        room.model.putBack()
        room.model.finishDate()
        assertNull(room.state.problem)
        room.model.typeDate("2016")
        assertEquals(Messages.NO_OPEN_BOOK, room.state.problem?.text)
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
