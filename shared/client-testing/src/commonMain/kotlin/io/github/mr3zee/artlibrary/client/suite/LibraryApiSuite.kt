package io.github.mr3zee.artlibrary.client.suite

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.ApplyResult
import io.github.mr3zee.artlibrary.api.library.CratedBook
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.Delivery
import io.github.mr3zee.artlibrary.api.library.DeliveryLine
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.ItemTray
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.LineResult
import io.github.mr3zee.artlibrary.api.library.OldShelf
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.SettledLine
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryRequest
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
import io.github.mr3zee.artlibrary.api.library.linesHereAlready
import io.github.mr3zee.artlibrary.api.library.with
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.ValueName
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.builtInStatusesOf
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The rules of one wing. They are the same for each wing, so each gateway runs the suite for the books and for a second wing.
 *
 * @param wing the gateway must have it
 */
abstract class LibraryApiSuite(private val wing: Wing = Wing.BOOKS) : GatewaySuite() {
    private val gateway by lazy { newGateway() }
    private val library get() = gateway.library(wing)

    private val cart = ItemPlace.Cart
    private val unread = StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED)
    private val read = StatusRef.BuiltIn(BuiltInStatus.FINISHED)

    /** The state that a client computes from the changes only. */
    private lateinit var client: Library

    private fun test(block: suspend () -> Unit) = run {
        gateway.registerReader("ann", wing)
        client = library.getLibrary()
        block()
        assertSameLibrary(library.getLibrary(), client)
    }

    private fun assertSameLibrary(expected: Library, actual: Library) {
        // The items and the editions have no order.
        fun Library.sorted() = copy(items = items.sortedBy { it.id }, editions = editions.sortedBy { it.id }, records = records.sortedBy { it.id })
        assertEquals(expected.sorted(), actual.sorted())
        val waiting = actual.deliveries.flatMap { it.lines }.mapNotNull { it.recordId }
        assertEquals((actual.items + actual.crate.map { it.item }).map { it.recordId }.toSet() + waiting, actual.recordIds().toSet())
    }

    private fun Library.after(change: LibraryChange): Library =
        assertIs<ApplyResult.Applied>(with(change), "$revision, ${change.revision}").library

    private fun LibraryChange.applied(): LibraryChange = also { client = client.after(it) }

    private fun firstShelf() = client.shelves.first().id
    private fun shelf(id: String = firstShelf()) = ItemPlace.OnShelf(id)
    private fun item(id: String): LibraryItem = client.items.single { it.id == id }
    private fun itemsOf(shelfId: String) = client.shelves.single { it.id == shelfId }.itemIds

    /** The kind of each item that [newRecord] makes. */
    private val kindOfWing = when (wing) {
        Wing.BOOKS -> ItemKind.BOOK
        Wing.VIDEO -> ItemKind.SERIES
        Wing.GAMES -> ItemKind.GAME
    }

    /** Writes a record by hand that this wing can have, and returns its ID. */
    private suspend fun newRecord(title: String = "T"): String = when (wing) {
        Wing.BOOKS -> gateway.books.createManual(ManualBookRequest(title)).id
        Wing.VIDEO -> gateway.records.createManual(ManualRecordRequest(title, details = RecordDetails.Series())).id
        Wing.GAMES -> gateway.records.createManual(ManualRecordRequest(title, details = RecordDetails.Game())).id
    }

    private suspend fun rename(recordId: String, title: String) {
        when (wing) {
            Wing.BOOKS -> gateway.books.updateManual(recordId, ManualBookRequest(title)).let { edition ->
                client = client.copy(editions = client.editions.map { if (it.id == edition.id) edition else it })
            }
            else -> {
                val details = client.records.single { it.id == recordId }.details
                gateway.records.updateManual(recordId, ManualRecordRequest(title, details = details)).let { record ->
                    client = client.copy(records = client.records.map { if (it.id == record.id) record else it })
                }
            }
        }
    }

    /** Only a book has a format. */
    private suspend fun setFormat(itemId: String, format: BookFormat?) {
        if (wing == Wing.BOOKS) library.setFormat(itemId, format).applied()
        else assertError(409, ApiErrorCode.ITEM_NOT_IN_LIBRARY, ApiErrorReason.WRONG_KIND, ApiErrorValues(itemKind = kindOfWing)) { library.setFormat(itemId, format) }
    }

    /** The IDs of the editions or of the other records. */
    private fun Library.recordIds() = editions.map { it.id } + records.map { it.id }
    private fun LibraryChange.recordIds() = editions.map { it.id } + records.map { it.id }

    private suspend fun add(place: ItemPlace = shelf(), index: Int = Int.MAX_VALUE): String {
        return library.addItem(newRecord(), ItemTarget(place, index)).also { it.change.applied() }.itemId
    }

    private suspend fun addShelf(index: Int = Int.MAX_VALUE): String =
        library.createShelf("S", index).also { it.change.applied() }.shelfId

    private suspend fun move(itemId: String, place: ItemPlace, index: Int): LibraryChange =
        library.moveItem(itemId, ItemTarget(place, index)).applied()

    private suspend fun addRead(itemId: String, date: String?, ratingQuarters: Int? = null, review: String? = null): String =
        library.addRead(itemId, ReadRequest(date, ratingQuarters, review)).also { it.change.applied() }.readId

    /** Changes a read as a client that showed its last values. */
    private suspend fun changeRead(readId: String, request: ReadRequest) {
        val old = client.items.firstNotNullOf { item -> item.reads.find { it.id == readId } }
        library.updateRead(readId, UpdateReadRequest(request, ReadRequest(old.date, old.ratingQuarters, old.review))).applied()
    }

    /** Adds a read and crosses it out. Returns the ID of the crossed-out line. */
    private suspend fun addLine(itemId: String, date: String? = "2019"): String {
        library.crossOutRead(addRead(itemId, date)).applied()
        return item(itemId).crossedOut.last().id
    }

    // Items.

    @Test
    fun addsItemAtIndex() = test {
        val first = add()
        val second = add(index = 0)
        val third = add(index = 1)
        assertEquals(listOf(second, third, first), itemsOf(firstShelf()))
        assertEquals(unread, item(first).status)

        val wish = add(cart)
        assertEquals(listOf(wish), client.cart)
        assertNull(item(wish).status)
        assertEquals(cart, item(wish).place)
    }

    @Test
    fun rejectsSecondItemWithSameEdition() = test {
        val record = newRecord()
        library.addItem(record, ItemTarget(cart, 0)).change.applied()
        for (place in listOf(cart, shelf())) {
            assertError(409, ApiErrorCode.ALREADY_IN_LIBRARY) { library.addItem(record, ItemTarget(place, 0)) }
        }
    }

    @Test
    fun rejectsWrongTarget() = test {
        val item = add()
        val record = newRecord()
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.addItem(record, ItemTarget(cart, -1)) }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.addItem(record, ItemTarget(shelf("x"), 0)) }
        assertError(404, if (wing == Wing.BOOKS) ApiErrorCode.EDITION_NOT_FOUND else ApiErrorCode.NOT_FOUND) { library.addItem("x", ItemTarget(cart, 0)) }
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.moveItem(item, ItemTarget(cart, -1)) }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.moveItem(item, ItemTarget(shelf("x"), 0)) }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.moveItem("x", ItemTarget(cart, 0)) }
    }

    @Test
    fun indexRefersToListWithoutMovedItem() = test {
        val (a, b, c) = List(3) { add() }
        move(a, shelf(), index = 1)
        assertEquals(listOf(b, a, c), itemsOf(firstShelf()))
        move(a, shelf(), index = 2)
        assertEquals(listOf(b, c, a), itemsOf(firstShelf()))
        move(a, shelf(), index = 0)
        assertEquals(listOf(a, b, c), itemsOf(firstShelf()))
        move(a, shelf(), index = 100)
        assertEquals(listOf(b, c, a), itemsOf(firstShelf()))
        val change = move(a, shelf(), index = 2)
        assertEquals(listOf(b, c, a), change.shelves.single().itemIds)
    }

    @Test
    fun movesInsideCart() = test {
        val (a, b) = List(2) { add(cart) }
        val change = move(b, cart, index = 0)
        assertEquals(listOf(b, a), client.cart)
        assertEquals(emptyList(), change.shelves)
        assertNull(item(b).status)
    }

    // The trays of the wishlist (P-235).

    private suspend fun wish(tray: Int): String = library.addItem(newRecord(), ItemTarget(cart, Int.MAX_VALUE, tray = ItemTray(tray))).also { it.change.applied() }.itemId

    private fun assertTrays(vararg expected: Pair<String, Int>) = assertEquals(expected.toList(), client.cart.zip(client.cartTrays))

    @Test
    fun theOtherItemsStayOnTheirTrays() = test {
        val (a, b, c) = listOf(wish(0), wish(0), wish(1))
        val d = wish(2)
        move(a, shelf(), index = 0)
        assertTrays(b to 0, c to 1, d to 2)
        library.removeItem(c).applied()
        assertTrays(b to 0, d to 2)
        library.moveItem(a, ItemTarget(cart, 1, tray = ItemTray(1))).applied()
        assertTrays(b to 0, a to 1, d to 2)
        // Without a tray, an item goes to the one of the item before it.
        val e = add(cart)
        assertTrays(b to 0, a to 1, d to 2, e to 2)
    }

    @Test
    fun theLastItemsOfAFullTrayCross() = test {
        val (a, b, c) = listOf(wish(0), wish(0), wish(1))
        val d = library.addItem(newRecord(), ItemTarget(cart, 0, tray = ItemTray(0, crossingItemIds = listOf(b)))).also { it.change.applied() }.itemId
        assertTrays(d to 0, a to 0, b to 1, c to 1)
        library.moveItem(c, ItemTarget(cart, 0, tray = ItemTray(0, opened = 1, crossingItemIds = listOf(a)))).applied()
        assertTrays(c to 0, d to 0, a to 1, b to 2)
    }

    @Test
    fun rejectsATrayThatDoesNotFit() = test {
        val (a, b) = listOf(wish(0), wish(1))
        val onShelf = add()
        for (tray in listOf(ItemTray(0), ItemTray(3), ItemTray(1, crossingItemIds = listOf(a)), ItemTray(1, crossingItemIds = listOf(onShelf)))) {
            assertError(409, ApiErrorCode.SHELF_CHANGED, ApiErrorReason.WISHLIST_CHANGED) { library.moveItem(onShelf, ItemTarget(cart, 2, tray = tray)) }
        }
        for (target in listOf(ItemTarget(shelf(), 0, tray = ItemTray(0)), ItemTarget(cart, 0, tray = ItemTray(0, opened = 1)))) {
            assertError(400, ApiErrorCode.BAD_REQUEST, ApiErrorReason.WRONG_TRAY) { library.moveItem(b, target) }
        }
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.moveItem(b, ItemTarget(cart, 0, tray = ItemTray(-1))) }
    }

    @Test
    fun keepsStatusBetweenShelves() = test {
        val other = addShelf()
        val item = add()
        val dropped = StatusRef.BuiltIn(BuiltInStatus.DROPPED)
        library.setStatus(item, dropped).applied()
        val change = move(item, shelf(other), index = 0)
        assertEquals(setOf(firstShelf(), other), change.shelves.map { it.id }.toSet())
        assertNull(change.cart)
        assertEquals(dropped, item(item).status)
        assertEquals(shelf(other), item(item).place)
        assertEquals(emptyList(), itemsOf(firstShelf()))
    }

    @Test
    fun changesStatusBetweenCartAndShelf() = test {
        val item = add(cart)
        setFormat(item, BookFormat.PAPER)
        move(item, shelf(), index = 0)
        assertEquals(unread, item(item).status)

        library.setStatus(item, StatusRef.BuiltIn(BuiltInStatus.POSTPONED)).applied()
        move(item, cart, index = 0)
        assertNull(item(item).status)
        assertEquals(BookFormat.PAPER.takeIf { wing == Wing.BOOKS }, item(item).format)
        move(item, shelf(), index = 0)
        assertEquals(unread, item(item).status)
    }

    @Test
    fun rejectsMoveToCartWithReads() = test {
        val item = add()
        val readId = addRead(item, "2020")
        assertError(409, ApiErrorCode.ITEM_HAS_READS, ApiErrorReason.ITEM_HAS_LINES, ApiErrorValues(itemKind = kindOfWing)) { library.moveItem(item, ItemTarget(cart, 0)) }
        library.crossOutRead(readId).applied()
        move(item, cart, index = 0)
        assertEquals(listOf(item), client.cart)
    }

    @Test
    fun removesItem() = test {
        val (stays, wish) = List(2) { add(cart) }
        assertEquals(listOf(wish), library.removeItem(wish).applied().removedItemIds)
        assertEquals(listOf(stays), client.cart)
        assertEquals(listOf(stays), client.items.map { it.id })
        assertError(404, ApiErrorCode.NOT_FOUND) { library.removeItem(wish) }
    }

    /** Each other book goes through the crate, so one step never deletes a text. */
    @Test
    fun removesOnlyAnUntouchedItemOfTheCart() = test {
        val withLine = add().also { library.crossOutRead(addRead(it, "2020")).applied() }
        move(withLine, cart, index = 0)
        val withNotes = add(cart).also { library.setPrivateNotes(it, PrivateNotesRequest("Mine")).applied() }
        val withRead = add().also { addRead(it, "2020") }
        val withOpinion = add().also { library.setOpinion(it, OpinionRequest(16, "Slow")).applied() }
        val onShelf = add()
        val crated = add(cart).also { put(it) }
        val before = client
        for (item in listOf(withLine, withNotes, withRead, withOpinion, onShelf)) {
            assertError(409, ApiErrorCode.ITEM_NOT_NEW) { library.removeItem(item) }
        }
        assertError(409, ApiErrorCode.ITEM_NOT_NEW, ApiErrorReason.ITEM_IN_CRATE) { library.removeItem(crated) }
        assertSameLibrary(library.getLibrary(), before)
    }

    // Status and format.

    @Test
    fun setsEveryStatus() = test {
        val item = add()
        for (status in builtInStatusesOf(ItemKind.BOOK)) {
            library.setStatus(item, StatusRef.BuiltIn(status)).applied()
            assertEquals(StatusRef.BuiltIn(status), item(item).status)
        }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.setStatus(item, StatusRef.Custom("x")) }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.setStatus("x", read) }
    }

    @Test
    fun itemOnCartHasNoStatusAndNoReads() = test {
        val wish = add(cart)
        assertError(409, ApiErrorCode.ITEM_NOT_IN_LIBRARY) { library.setStatus(wish, read) }
        assertError(409, ApiErrorCode.ITEM_NOT_IN_LIBRARY) { library.addRead(wish, ReadRequest("2020")) }
    }

    @Test
    fun setsAndDeletesFormat() = test {
        val item = add()
        setFormat(item, BookFormat.EBOOK)
        if (wing == Wing.BOOKS) assertEquals(BookFormat.EBOOK, item(item).format)
        setFormat(item, null)
        assertNull(item(item).format)
    }

    // Reads.

    @Test
    fun newReadFinishesUnreadAndReadingBooks() = test {
        val custom = library.createCustomStatus(CustomStatusRequest("Lent", "#112233")).also { it.change.applied() }
        val expected = mapOf(
            unread to read,
            StatusRef.BuiltIn(BuiltInStatus.IN_PROGRESS) to read,
            read to read,
            StatusRef.BuiltIn(BuiltInStatus.POSTPONED) to StatusRef.BuiltIn(BuiltInStatus.POSTPONED),
            StatusRef.BuiltIn(BuiltInStatus.DROPPED) to StatusRef.BuiltIn(BuiltInStatus.DROPPED),
            StatusRef.Custom(custom.statusId) to StatusRef.Custom(custom.statusId),
        )
        for ((before, after) in expected) {
            val item = add()
            library.setStatus(item, before).applied()
            addRead(item, "2020")
            assertEquals(after, item(item).status)
        }
    }

    @Test
    fun returnsNewestReadFirst() = test {
        val item = add()
        val march = addRead(item, "2020-03")
        val year = addRead(item, "2020")
        val day = addRead(item, "2020-03-01")
        val old = addRead(item, "2019-12-31")
        val secondMarch = addRead(item, "2020-03")
        assertEquals(listOf(day, secondMarch, march, year, old), item(item).reads.map { it.id })

        changeRead(old, ReadRequest("2020-03"))
        assertEquals(listOf(day, secondMarch, old, march, year), item(item).reads.map { it.id })
    }

    @Test
    fun readWithoutADateIsTheOldest() = test {
        val item = add()
        val first = addRead(item, null, ratingQuarters = 40)
        assertEquals(Experience(first, date = null, ratingQuarters = 40), item(item).latestRead)
        val second = addRead(item, null)
        val old = addRead(item, "0001")
        assertEquals(listOf(old, second, first), item(item).reads.map { it.id })

        // A read that gets a date or loses it keeps its order of creation.
        changeRead(first, ReadRequest("2020", review = "Good"))
        assertEquals(listOf(first, old, second), item(item).reads.map { it.id })
        changeRead(old, ReadRequest())
        assertEquals(listOf(first, old, second), item(item).reads.map { it.id })
        changeRead(first, ReadRequest())
        assertEquals(listOf(old, second, first), item(item).reads.map { it.id })
        assertEquals(Experience(first), item(item).reads.last())
    }

    /** All implementations have the order of this list. */
    @Test
    fun readsHaveOneOrder() = test {
        class Expected(val id: String, val number: Int, var date: String?)

        val random = Random(1)
        // The year is before its months, and the month is before its days.
        val dates = listOf(null, null, "2019-12-31", "2020", "2020-03", "2020-03-01", "2020-03-31", "2021")
        val expected = mutableListOf<Expected>()
        val item = add()
        repeat(60) { step ->
            val date = dates.random(random)
            if (expected.size < 3 || random.nextInt(3) == 0) {
                expected += Expected(addRead(item, date), number = step, date)
            } else {
                val read = expected.random(random)
                read.date = date
                changeRead(read.id, ReadRequest(date))
            }
            val order = expected.sortedWith(compareByDescending<Expected> { it.date.orEmpty() }.thenByDescending { it.number })
            assertEquals(order.map { it.id to it.date }, item(item).reads.map { it.id to it.date }, "step $step")
        }
    }

    @Test
    fun updateAndCrossOutOfReadKeepStatus() = test {
        val item = add()
        val readId = addRead(item, "2020", ratingQuarters = 32, review = " Good.\n")
        assertEquals("Good.", item(item).latestRead?.review)
        library.setStatus(item, unread).applied()

        changeRead(readId, ReadRequest("2021", review = " "))
        assertEquals("2021", item(item).latestRead?.date)
        assertNull(item(item).latestRead?.ratingQuarters)
        assertNull(item(item).latestRead?.review)
        assertEquals(unread, item(item).status)

        library.setStatus(item, read).applied()
        library.crossOutRead(readId).applied()
        assertEquals(emptyList(), item(item).reads)
        assertEquals(read, item(item).status)
        assertError(404, ApiErrorCode.NOT_FOUND) { library.crossOutRead(readId) }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.updateRead(readId, UpdateReadRequest(ReadRequest("2021"), ReadRequest())) }
    }

    @Test
    fun setsAndCrossesOutTheOpinion() = test {
        val item = add()
        library.setStatus(item, StatusRef.BuiltIn(BuiltInStatus.DROPPED)).applied()
        library.setOpinion(item, OpinionRequest(17, " Too slow.\n")).applied()
        assertEquals(Opinion(17, "Too slow."), item(item).opinion)
        assertEquals(StatusRef.BuiltIn(BuiltInStatus.DROPPED), item(item).status)

        val readId = addRead(item, "2020", ratingQuarters = 36)
        assertEquals(Opinion(17, "Too slow."), item(item).opinion)
        library.setOpinion(item, OpinionRequest(40, " ", shown = item(item).opinion)).applied()
        assertEquals(Opinion(40), item(item).opinion)
        assertEquals(listOf(Experience(readId, "2020", 36)), item(item).reads)
        library.setOpinion(item, OpinionRequest(review = " ")).applied()
        assertNull(item(item).opinion)
    }

    @Test
    fun opinionNeedsAShelf() = test {
        val item = add(cart)
        for (request in listOf(OpinionRequest(16), OpinionRequest())) {
            assertError(409, ApiErrorCode.ITEM_NOT_IN_LIBRARY) { library.setOpinion(item, request) }
        }
        move(item, shelf(), index = 0)
        library.setOpinion(item, OpinionRequest(16)).applied()
        assertError(409, ApiErrorCode.ITEM_HAS_READS, ApiErrorReason.ITEM_HAS_LINES, ApiErrorValues(itemKind = kindOfWing)) { library.moveItem(item, ItemTarget(cart, 0)) }
        library.setOpinion(item, OpinionRequest()).applied()
        move(item, cart, index = 0)
        assertEquals(listOf(item), client.cart)
        assertError(404, ApiErrorCode.NOT_FOUND) { library.setOpinion("x", OpinionRequest(16)) }
    }

    @Test
    fun rejectsWrongOpinion() = test {
        val item = add()
        val wrong = listOf(-4, 0, 3, 41).map { OpinionRequest(it) } + OpinionRequest(review = "a".repeat(LibraryLimits.REVIEW_MAX_LENGTH + 1))
        for (request in wrong) assertError(400, ApiErrorCode.BAD_REQUEST) { library.setOpinion(item, request) }
        library.setOpinion(item, OpinionRequest(40, "ж".repeat(LibraryLimits.REVIEW_MAX_LENGTH))).applied()
        assertEquals(LibraryLimits.REVIEW_MAX_LENGTH, item(item).opinion?.review?.length)
    }

    @Test
    fun setsChangesAndCrossesOutPrivateNotes() = test {
        for (item in listOf(add(), add(cart))) {
            val before = item(item)
            library.setPrivateNotes(item, PrivateNotesRequest(" Lent to Bob.\nAsk in May. ")).applied()
            assertEquals(before.copy(privateNotes = "Lent to Bob.\nAsk in May."), item(item))
            for (empty in listOf(null, " \n")) {
                library.setPrivateNotes(item, PrivateNotesRequest("Bob has it", shown = item(item).privateNotes)).applied()
                assertEquals("Bob has it", item(item).privateNotes)
                library.setPrivateNotes(item, PrivateNotesRequest(empty)).applied()
                for (line in item(item).crossedOut) library.rubOutLine(line.id).applied()
                assertEquals(before, item(item))
            }
        }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.setPrivateNotes("x", PrivateNotesRequest("Text")) }
    }

    @Test
    fun aMoveKeepsThePrivateNotes() = test {
        val item = add()
        library.setPrivateNotes(item, PrivateNotesRequest("Mine")).applied()
        for (place in listOf(cart, shelf())) {
            move(item, place, index = 0)
            assertEquals("Mine", item(item).privateNotes)
        }
        addRead(item, "2020")
        library.setOpinion(item, OpinionRequest(16)).applied()
        assertEquals("Mine", item(item).privateNotes)
    }

    @Test
    fun rejectsWrongPrivateNotes() = test {
        val item = add()
        val longest = "ж".repeat(LibraryLimits.PRIVATE_NOTES_MAX_LENGTH)
        library.setPrivateNotes(item, PrivateNotesRequest(longest)).applied()
        for (wrong in listOf(longest + "ж", "a\u0000")) {
            assertError(400, ApiErrorCode.BAD_REQUEST) { library.setPrivateNotes(item, PrivateNotesRequest(wrong)) }
        }
        assertEquals(longest, item(item).privateNotes)
    }

    @Test
    fun keepsTheQuartersOfARating() = test {
        val item = add()
        val readId = addRead(item, "2020", ratingQuarters = 4)
        for (quarters in listOf(33, 34, 35, 40)) {
            changeRead(readId, ReadRequest("2020", quarters))
            assertEquals(quarters, item(item).latestRead?.ratingQuarters)
        }
    }

    @Test
    fun rejectsWrongRead() = test {
        val item = add()
        val wrong = listOf(
            ReadRequest(""),
            ReadRequest("2020-02-30"),
            ReadRequest("2020", ratingQuarters = -4),
            ReadRequest("2020", ratingQuarters = 0),
            ReadRequest("2020", ratingQuarters = 3),
            ReadRequest("2020", ratingQuarters = 41),
            ReadRequest("2020", review = "a".repeat(LibraryLimits.REVIEW_MAX_LENGTH + 1)),
        )
        for (request in wrong) assertError(400, ApiErrorCode.BAD_REQUEST) { library.addRead(item, request) }
        assertEquals(unread, item(item).status)
    }

    // Shelves.

    @Test
    fun createsAndMovesShelves() = test {
        val a = firstShelf()
        val b = addShelf()
        val c = addShelf(index = 0)
        assertEquals(listOf(c, a, b), client.shelves.map { it.id })
        library.moveShelf(c, index = 1).applied()
        assertEquals(listOf(a, c, b), client.shelves.map { it.id })
        library.moveShelf(a, index = 100).applied()
        assertEquals(listOf(c, b, a), client.shelves.map { it.id })

        assertError(400, ApiErrorCode.BAD_REQUEST) { library.createShelf("S", -1) }
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.moveShelf(a, -1) }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.moveShelf("x", 0) }
    }

    @Test
    fun renamesShelf() = test {
        val item = add()
        library.renameShelf(firstShelf(), " Poetry ").applied()
        assertEquals("Poetry", client.shelves.single().name)
        assertEquals(listOf(item), client.shelves.single().itemIds)
        assertError(400, ApiErrorCode.BAD_REQUEST, ApiErrorReason.TOO_SHORT, ApiErrorValues(ValueName.SHELF_NAME, min = 1)) { library.renameShelf(firstShelf(), " ") }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.renameShelf("x", "Poetry") }
    }

    @Test
    fun reordersShelfWithAllItemsOnly() = test {
        val (a, b, c) = List(3) { add() }
        library.reorderShelf(firstShelf(), listOf(c, a, b)).applied()
        assertEquals(listOf(c, a, b), itemsOf(firstShelf()))
        for (order in listOf(listOf(a, b), listOf(a, b, b), listOf(a, b, c, c), listOf(a, b, "x"), emptyList())) {
            assertError(409, ApiErrorCode.SHELF_CHANGED) { library.reorderShelf(firstShelf(), order) }
        }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.reorderShelf("x", emptyList()) }
    }

    @Test
    fun deletesShelfAndMovesItems() = test {
        val a = firstShelf()
        val b = addShelf()
        val onB = add(shelf(b))
        val (first, second) = List(2) { add(shelf(a)) }

        assertError(409, ApiErrorCode.SHELF_NOT_DELETABLE, ApiErrorReason.SHELF_HAS_ITEMS) { library.deleteShelf(a) }
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.deleteShelf(a, moveItemsToShelfId = a) }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.deleteShelf(a, moveItemsToShelfId = "x") }
        library.deleteShelf(a, moveItemsToShelfId = b).applied()
        assertEquals(listOf(b), client.shelves.map { it.id })
        assertEquals(listOf(onB, first, second), itemsOf(b))
        assertEquals(shelf(b), item(first).place)
    }

    @Test
    fun blankShelfForItemsMeansNotSet() = test {
        addShelf()
        add()
        assertError(409, ApiErrorCode.SHELF_NOT_DELETABLE, ApiErrorReason.SHELF_HAS_ITEMS) { library.deleteShelf(firstShelf(), " ") }
    }

    @Test
    fun deletesEmptyShelfButNotTheOnlyShelf() = test {
        val b = addShelf()
        library.deleteShelf(b).applied()
        assertEquals(1, client.shelves.size)
        assertError(409, ApiErrorCode.SHELF_NOT_DELETABLE, ApiErrorReason.LAST_SHELF) { library.deleteShelf(firstShelf()) }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.deleteShelf(b) }
    }

    // Custom statuses.

    @Test
    fun managesCustomStatuses() = test {
        val first = library.createCustomStatus(CustomStatusRequest(" Lent ", "#AABBCC")).also { it.change.applied() }.statusId
        val second = library.createCustomStatus(CustomStatusRequest("Lent", "#000000")).also { it.change.applied() }.statusId
        library.updateCustomStatus(first, CustomStatusRequest("Gift", "#ffffff")).applied()
        assertEquals(
            listOf(CustomStatus(first, "Gift", "#ffffff"), CustomStatus(second, "Lent", "#000000")),
            client.customStatuses,
        )
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.createCustomStatus(CustomStatusRequest("", "#000000")) }
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.updateCustomStatus(first, CustomStatusRequest("A", "red")) }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.updateCustomStatus("x", CustomStatusRequest("A", "#000000")) }
    }

    @Test
    fun replacesDeletedCustomStatus() = test {
        val status = library.createCustomStatus(CustomStatusRequest("Lent", "#aabbcc")).also { it.change.applied() }.statusId
        val (lent, other) = List(2) { add() }
        library.setStatus(lent, StatusRef.Custom(status)).applied()

        val change = library.deleteCustomStatus(status, BuiltInStatus.FINISHED).applied()
        assertEquals(listOf(lent), change.items.map { it.id })
        assertEquals(read, item(lent).status)
        assertEquals(unread, item(other).status)
        assertEquals(emptyList(), client.customStatuses)
        assertError(404, ApiErrorCode.NOT_FOUND) { library.deleteCustomStatus(status, BuiltInStatus.FINISHED) }
    }

    @Test
    fun limitsCustomStatuses() = test {
        val request = CustomStatusRequest("A", "#aabbcc")
        repeat(LibraryLimits.MAX_CUSTOM_STATUSES) { library.createCustomStatus(request).change.applied() }
        assertError(429, ApiErrorCode.CUSTOM_STATUS_LIMIT, values = ApiErrorValues(max = LibraryLimits.MAX_CUSTOM_STATUSES)) { library.createCustomStatus(request) }
    }

    // The crossed-out lines.

    private fun CrossedOutLine.content() = listOf(kind, date, ratingQuarters, text, readsAbove)

    /** The dates of the card from the top to the bottom, with "-" before a crossed-out one. */
    private fun card(itemId: String): List<String> {
        val reads = item(itemId).reads
        val lines = item(itemId).crossedOut.filter { it.kind == CrossedOutKind.READ }
        return (0..reads.size).flatMap { above ->
            lines.filter { it.readsAbove == above }.map { "-${it.date} ${it.text}" } + listOfNotNull(reads.getOrNull(above)?.let { "${it.date} ${it.review}" })
        }
    }

    @Test
    fun aCrossedOutReadStaysOnTheCard() = test {
        val item = add()
        addRead(item, "2020", review = "A")
        val read = addRead(item, "2020", ratingQuarters = 36, review = "B")
        addRead(item, "2021", review = "C")
        addRead(item, null, review = "D")
        library.crossOutRead(read).applied()
        val line = item(item).crossedOut.single()
        assertEquals(listOf(CrossedOutKind.READ, "2020", 36, "B", 1), line.content())
        assertEquals(listOf("2021 C", "-2020 B", "2020 A", "null D"), card(item))
        assertError(404, ApiErrorCode.NOT_FOUND) { library.crossOutRead(read) }

        // A new read with the same date is above it.
        addRead(item, "2020", review = "E")
        assertEquals(listOf("2021 C", "2020 E", "-2020 B", "2020 A", "null D"), card(item))
        library.restoreLine(line.id).applied()
        assertEquals(listOf("2021 C", "2020 E", "2020 B", "2020 A", "null D"), card(item))
        assertEquals(this.read, item(item).status)
        assertError(404, ApiErrorCode.NOT_FOUND) { library.restoreLine(line.id) }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.rubOutLine(line.id) }
    }

    @Test
    fun theOpinionAndTheNotesAreExchangedWithTheirLines() = test {
        val item = add()
        library.setOpinion(item, OpinionRequest(16, "Old")).applied()
        library.setOpinion(item, OpinionRequest()).applied()
        library.setPrivateNotes(item, PrivateNotesRequest("Old")).applied()
        library.setPrivateNotes(item, PrivateNotesRequest(text = null)).applied()
        val lines = item(item).crossedOut
        assertEquals(listOf(listOf(CrossedOutKind.NOTES, null, null, "Old", 0), listOf(CrossedOutKind.OPINION, null, 16, "Old", 0)), lines.map { it.content() })
        // With nothing on the paper, there is nothing to cross out.
        library.setOpinion(item, OpinionRequest()).applied()
        library.setPrivateNotes(item, PrivateNotesRequest(" ")).applied()
        assertEquals(lines, item(item).crossedOut)

        library.setOpinion(item, OpinionRequest(review = "New")).applied()
        library.setPrivateNotes(item, PrivateNotesRequest("New")).applied()
        for (line in lines) library.restoreLine(line.id).applied()
        assertEquals(Opinion(16, "Old") to "Old", item(item).let { it.opinion to it.privateNotes })
        assertEquals(listOf("New", "New"), item(item).crossedOut.map { it.text })
        library.setPrivateNotes(item, PrivateNotesRequest(text = null)).applied()
        // The last crossed-out one is first.
        assertEquals(listOf("Old", "New", "New"), item(item).crossedOut.map { it.text })
    }

    /** The client tells what it showed before the save. Another text of the server is from another device. */
    @Test
    fun aSaveKeepsATextThatTheClientNeverShowed() = test {
        val item = add()
        val read = addRead(item, "2020", review = "Phone")
        val old = ReadRequest("2019", review = "Start")
        library.updateRead(read, UpdateReadRequest(ReadRequest("2021", review = "Desk"), shown = old)).applied()
        assertEquals(listOf("2021 Desk", "-2020 Phone"), card(item))
        library.updateRead(read, UpdateReadRequest(ReadRequest("2021", review = "Desk"), shown = old)).applied()
        assertEquals(1, item(item).crossedOut.size)
        library.restoreLine(item(item).crossedOut.single().id).applied()
        assertEquals(listOf("2021 Desk", "2020 Phone"), card(item))
        // An older text of the same read is below it.
        library.updateRead(read, UpdateReadRequest(ReadRequest("2021", review = "Newer"), shown = old)).applied()
        assertEquals(listOf("2021 Newer", "-2021 Desk", "2020 Phone"), card(item))
        library.rubOutLine(item(item).crossedOut.single().id).applied()

        library.setOpinion(item, OpinionRequest(16, "Phone")).applied()
        library.setOpinion(item, OpinionRequest(16, "Desk")).applied()
        library.setPrivateNotes(item, PrivateNotesRequest("Phone")).applied()
        library.setPrivateNotes(item, PrivateNotesRequest("Desk", shown = "Start")).applied()
        assertEquals(listOf("Phone", "Phone"), item(item).crossedOut.map { it.text })
        library.setOpinion(item, OpinionRequest(20, "Desk", shown = Opinion(16, "Desk"))).applied()
        library.setPrivateNotes(item, PrivateNotesRequest("Desk 2", shown = "Desk")).applied()
        assertEquals(2, item(item).crossedOut.size)
    }

    @Test
    fun theCartHasOnlyTheNotesAgain() = test {
        val item = add()
        val line = addLine(item)
        library.setPrivateNotes(item, PrivateNotesRequest("Mine")).applied()
        library.setPrivateNotes(item, PrivateNotesRequest(text = null)).applied()
        // A crossed-out line doesn't keep a book away from the cart.
        move(item, cart, index = 0)
        assertEquals(2, item(item).crossedOut.size)
        assertError(409, ApiErrorCode.ITEM_NOT_IN_LIBRARY) { library.restoreLine(line) }
        library.restoreLine(item(item).crossedOut.last().id).applied()
        assertEquals("Mine", item(item).privateNotes)
        library.rubOutLine(line).applied()
        assertEquals(emptyList(), item(item).crossedOut)
    }

    @Test
    fun aFullCardKeepsEachText() = test {
        val item = add()
        repeat(LibraryLimits.MAX_CROSSED_OUT_LINES) { library.setPrivateNotes(item, PrivateNotesRequest("Text $it")).applied() }
        library.setPrivateNotes(item, PrivateNotesRequest("Last")).applied()
        for (text in listOf(null, "Next")) {
            assertError(429, ApiErrorCode.CROSSED_OUT_LIMIT, values = ApiErrorValues(max = LibraryLimits.MAX_CROSSED_OUT_LINES)) { library.setPrivateNotes(item, PrivateNotesRequest(text)) }
        }
        val read = addRead(item, "2020")
        assertError(429, ApiErrorCode.CROSSED_OUT_LIMIT, values = ApiErrorValues(max = LibraryLimits.MAX_CROSSED_OUT_LINES)) { library.crossOutRead(read) }
        // An exchange needs no space.
        library.restoreLine(item(item).crossedOut.last().id).applied()
        assertEquals("Text 0", item(item).privateNotes)
        library.rubOutLine(item(item).crossedOut.last().id).applied()
        library.crossOutRead(read).applied()
        assertEquals(LibraryLimits.MAX_CROSSED_OUT_LINES, item(item).crossedOut.size)
    }

    // The crate.

    private fun crateIds() = client.crate.map { it.item.id }

    private suspend fun put(itemId: String): LibraryChange = library.putInCrate(itemId, crateIds()).applied()

    private suspend fun takeBack(itemId: String): LibraryChange =
        library.moveItem(itemId, assertNotNull(client.crate.single { it.item.id == itemId }.from)).applied()

    @Test
    fun aBookGoesIntoTheCrateAndBackWithEverything() = test {
        val (first, book, last) = List(3) { add() }
        addRead(book, "2020", ratingQuarters = 30, review = "Good")
        library.setOpinion(book, OpinionRequest(16, "Slow")).applied()
        library.setPrivateNotes(book, PrivateNotesRequest("Mine")).applied()
        addLine(book)
        setFormat(book, BookFormat.EBOOK)
        val before = client

        val change = put(book)
        assertEquals(listOf(book), change.removedItemIds)
        assertEquals(before.revision + 1, change.revision)
        assertEquals(listOf(CratedBook(before.items.single { it.id == book }.copy(place = ItemPlace.Crate), ItemTarget(shelf(), 1))), client.crate)
        assertEquals(listOf(first, last), itemsOf(firstShelf()))
        assertEquals(before.editions.toSet(), client.editions.toSet())

        assertEquals(emptyList(), takeBack(book).crate)
        assertSameLibrary(before.copy(revision = client.revision), client)
    }

    @Test
    fun aWishKeepsNoStatusInTheCrate() = test {
        val (first, wish) = List(2) { add(cart) }
        put(wish)
        assertEquals(CratedBook(client.crate.single().item, ItemTarget(cart, 1)), client.crate.single())
        assertNull(client.crate.single().item.status)
        takeBack(wish)
        assertEquals(listOf(first, wish), client.cart)
        put(wish)
        move(wish, shelf(), 0)
        assertEquals(unread, item(wish).status)
    }

    @Test
    fun theCrateHasTheOldestBookFirst() = test {
        val books = List(3) { add(if (it == 1) cart else shelf()) }
        for (book in books) put(book)
        assertEquals(books, crateIds())
        takeBack(books[0])
        put(books[0])
        assertEquals(listOf(books[1], books[2], books[0]), crateIds())
    }

    @Test
    fun theOldPlaceOfABookChangesWithTheShelves() = test {
        val (a, b, c) = List(3) { add() }
        put(c)
        // The shelf has fewer books now, so the book goes to the end.
        val other = addShelf()
        move(a, shelf(other), 0)
        takeBack(c)
        assertEquals(listOf(b, c), itemsOf(firstShelf()))

        // The books of the shelf move to another shelf, and then the book from the crate follows them.
        put(b)
        assertEquals(1, library.deleteShelf(firstShelf(), other).applied().crate?.size)
        takeBack(b)
        assertEquals(listOf(a, c, b), itemsOf(other))

        // An empty shelf goes away without another shelf for its books.
        val empty = addShelf()
        move(b, shelf(empty), 0)
        put(b)
        library.deleteShelf(empty).applied()
        assertEquals(listOf(null), client.crate.map { it.from })
        assertEquals(unread, client.crate.single().item.status)
        move(b, shelf(other), 0)
        assertNull(library.deleteShelf(addShelf()).applied().crate)
    }

    @Test
    fun refusesACrateThatTheClientDoesNotKnow() = test {
        val (a, b) = List(2) { add() }
        put(a)
        assertError(409, ApiErrorCode.CRATE_CHANGED) { library.putInCrate(b, emptyList()) }
        assertError(409, ApiErrorCode.CRATE_CHANGED) { library.putInCrate(b, listOf(a, b)) }
        assertError(409, ApiErrorCode.CRATE_CHANGED) { library.putInCrate(a, listOf(a)) }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.putInCrate("x", emptyList()) }
    }

    @Test
    fun emptiesOnlyTheseBooks() = test {
        val books = List(4) { add() }
        for (book in books.take(3)) put(book)
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.emptyCrate(emptyList()) }
        for (wrong in listOf(books[3], "x")) {
            assertError(409, ApiErrorCode.CRATE_CHANGED) { library.emptyCrate(listOf(books[0], wrong)) }
        }
        val change = library.emptyCrate(listOf(books[1])).applied()
        assertEquals(LibraryChange(wing, revision = change.revision, crate = change.crate), change)
        assertEquals(listOf(books[0], books[2]), crateIds())
        assertEquals(3, client.recordIds().size)
        assertError(409, ApiErrorCode.CRATE_CHANGED) { library.emptyCrate(books.take(3)) }
        library.emptyCrate(crateIds()).applied()
        assertEquals(listOf(item(books[3]).recordId), client.recordIds())
    }

    @Test
    fun aBookInTheCrateDoesNotChange() = test {
        val book = add()
        val line = addLine(book)
        val read = addRead(book, "2020")
        put(book)
        val calls = listOf<suspend () -> Unit>(
            { library.setStatus(book, unread) },
            { library.setFormat(book, null) },
            { library.setOpinion(book, OpinionRequest(null, null)) },
            { library.setPrivateNotes(book, PrivateNotesRequest(null)) },
            { library.addRead(book, ReadRequest("2020")) },
            { library.updateRead(read, UpdateReadRequest(ReadRequest("2020"), ReadRequest())) },
            { library.crossOutRead(read) },
            { library.restoreLine(line) },
            { library.rubOutLine(line) },
        )
        for (call in calls) assertError(409, ApiErrorCode.ITEM_NOT_IN_LIBRARY, ApiErrorReason.ITEM_IN_CRATE) { call() }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.setStatus(book, StatusRef.Custom("x")) }
        assertError(409, ApiErrorCode.ITEM_HAS_READS, ApiErrorReason.ITEM_HAS_LINES, ApiErrorValues(itemKind = kindOfWing)) { library.moveItem(book, ItemTarget(cart, 0)) }
        val record = client.recordIds().single()
        for (id in listOf(record, "x")) {
            assertError(400, ApiErrorCode.BAD_REQUEST) { library.addItem(id, ItemTarget(ItemPlace.Crate, 0)) }
        }
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.moveItem(book, ItemTarget(ItemPlace.Crate, 0)) }
        assertError(409, ApiErrorCode.ALREADY_IN_LIBRARY, ApiErrorReason.ITEM_IN_CRATE) { library.addItem(record, ItemTarget(cart, 0)) }
    }

    @Test
    fun aDeletedStatusIsReplacedInTheCrate() = test {
        val book = add()
        val status = library.createCustomStatus(CustomStatusRequest("Lent", "#aabbcc")).also { it.change.applied() }.statusId
        library.setStatus(book, StatusRef.Custom(status)).applied()
        put(book)
        assertEquals(emptyList(), library.deleteCustomStatus(status, BuiltInStatus.FINISHED).applied().items)
        assertEquals(read, client.crate.single().item.status)
    }

    // Old shelves on the ring.

    private fun ring() = client.oldShelves.map { it.id }

    private suspend fun removeShelf(id: String, target: String): LibraryChange = library.deleteShelf(id, target, ring()).applied()

    private suspend fun hangUp(id: String, index: Int? = null): LibraryChange = library.restoreShelf(id, index, ring()).applied()

    @Test
    fun aRemovedShelfComesBackWithItsBooks() = test {
        val other = firstShelf()
        val poetry = addShelf(index = 0)
        library.renameShelf(poetry, "Poetry").applied()
        val old = add(shelf(other))
        val (a, b, c) = List(3) { add(shelf(poetry)) }
        val label = removeShelf(poetry, other).oldShelves!!.single()
        assertEquals(OldShelf(label.id, "Poetry", listOf(a, b, c), index = 0), label)
        assertNotEquals(poetry, label.id)
        assertEquals(listOf(old, a, b, c), itemsOf(other))

        val change = hangUp(label.id)
        assertEquals(emptyList(), change.oldShelves)
        assertEquals(listOf(label.id, other), client.shelves.map { it.id })
        assertEquals(listOf(a, b, c), itemsOf(label.id))
        assertEquals(listOf(old), itemsOf(other))
        assertError(409, ApiErrorCode.OLD_SHELVES_CHANGED) { library.restoreShelf(label.id, null, emptyList()) }
    }

    @Test
    fun aBookThatTheUserMovedStaysThere() = test {
        val other = firstShelf()
        val poetry = addShelf()
        val (a, b, c, d, e) = List(5) { add(shelf(poetry)) }
        removeShelf(poetry, other)
        move(b, cart, index = 0)
        move(d, shelf(other), index = 0)
        // The user puts it back at the same place, so it didn't move.
        move(e, shelf(other), index = 4)
        library.setStatus(c, read).applied()
        library.reorderShelf(other, itemsOf(other).reversed()).applied()
        put(a)
        library.emptyCrate(listOf(a)).applied()
        val label = client.oldShelves.single()
        assertEquals(listOf(c, e), label.itemIds)
        hangUp(label.id, index = 0)
        assertEquals(listOf(c, e), itemsOf(label.id))
        assertEquals(label.id, firstShelf())
        assertEquals(listOf(d), itemsOf(other))
        assertEquals(listOf(b), client.cart)
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.restoreShelf(label.id, -1, emptyList()) }
    }

    @Test
    fun aBookFromTheCrateFollowsItsShelf() = test {
        val other = firstShelf()
        val poetry = addShelf()
        val (a, b, c) = List(3) { add(shelf(poetry)) }
        put(b)
        val label = removeShelf(poetry, other).oldShelves!!.single()
        assertEquals(listOf(a, c), label.itemIds)
        put(c)
        assertEquals(listOf(a), client.oldShelves.single().itemIds)
        hangUp(label.id)
        assertEquals(listOf(ItemTarget(shelf(label.id), 1), ItemTarget(shelf(other), 1)), client.crate.map { it.from })
        takeBack(b)
        assertEquals(listOf(a, b), itemsOf(label.id))
    }

    @Test
    fun shelvesThatWentOneAfterTheOtherComeBack() = test {
        val end = firstShelf()
        val (first, second) = List(2) { addShelf() }
        val a = add(shelf(first))
        val b = add(shelf(second))
        removeShelf(first, second)
        removeShelf(second, end)
        val (one, two) = client.oldShelves
        assertEquals(listOf(listOf(a), listOf(b, a)), client.oldShelves.map { it.itemIds })
        hangUp(one.id)
        assertEquals(listOf(b), client.oldShelves.single().itemIds)
        hangUp(two.id)
        assertEquals(listOf(emptyList(), listOf(a), listOf(b)), listOf(end, one.id, two.id).map(::itemsOf))
    }

    @Test
    fun theRingHasALimit() = test {
        val end = firstShelf()
        repeat(LibraryLimits.MAX_OLD_SHELVES) {
            val shelf = addShelf()
            add(shelf(shelf))
            removeShelf(shelf, end)
        }
        val next = addShelf()
        val book = add(shelf(next))
        assertError(429, ApiErrorCode.OLD_SHELF_LIMIT, values = ApiErrorValues(max = LibraryLimits.MAX_OLD_SHELVES)) { library.deleteShelf(next, end, ring()) }
        // An empty shelf leaves no label.
        assertNull(library.deleteShelf(addShelf()).applied().oldShelves)

        val gone = ring()[3]
        for (known in listOf(emptyList(), ring() - gone, ring() + "x")) {
            assertError(409, ApiErrorCode.OLD_SHELVES_CHANGED) { library.deleteOldShelf(gone, known) }
            assertError(409, ApiErrorCode.OLD_SHELVES_CHANGED) { library.restoreShelf(gone, null, known) }
            assertError(409, ApiErrorCode.OLD_SHELVES_CHANGED) { library.deleteShelf(next, end, known) }
        }
        assertError(409, ApiErrorCode.OLD_SHELVES_CHANGED) { library.deleteOldShelf("x", ring()) }
        val change = library.deleteOldShelf(gone, ring().reversed()).applied()
        assertEquals(LibraryChange(wing, revision = change.revision, oldShelves = change.oldShelves), change)
        removeShelf(next, end)
        assertEquals(listOf(book), client.oldShelves.last().itemIds)
    }

    // Cut statuses.

    private fun cut() = client.cutStatuses.map { it.id }

    private suspend fun createStatus(name: String): String =
        library.createCustomStatus(CustomStatusRequest(name, "#aabbcc")).also { it.change.applied() }.statusId

    @Test
    fun aCutStatusComesBackToItsBooks() = test {
        val (first, second) = listOf("Lent", "Gift").map { createStatus(it) }
        val (a, b, c, d) = List(4) { add() }
        for (book in listOf(a, b, c, d)) library.setStatus(book, StatusRef.Custom(first)).applied()
        put(d)
        val change = library.deleteCustomStatus(first, BuiltInStatus.NOT_STARTED, cut()).applied()
        val status = change.cutStatuses!!.single()
        assertNotEquals(first, status.id)
        assertEquals("Lent" to setOf(a, b, c, d), status.name to status.itemIds.toSet())

        // The same status again is also a choice of the user.
        library.setStatus(a, unread).applied()
        addRead(b, "2020")
        assertEquals(setOf(c, d), client.cutStatuses.single().itemIds.toSet())
        assertError(409, ApiErrorCode.CUT_STATUSES_CHANGED) { library.restoreCustomStatus(status.id, emptyList()) }
        assertError(409, ApiErrorCode.CUT_STATUSES_CHANGED) { library.restoreCustomStatus("x", cut()) }
        library.restoreCustomStatus(status.id, cut()).applied()
        assertEquals(listOf(CustomStatus(status.id, "Lent", "#aabbcc"), CustomStatus(second, "Gift", "#aabbcc")), client.customStatuses)
        assertEquals(listOf(unread, read, StatusRef.Custom(status.id)), listOf(a, b, c).map { item(it).status })
        assertEquals(StatusRef.Custom(status.id), client.crate.single().item.status)
        assertEquals(emptyList(), client.cutStatuses)
    }

    @Test
    fun theCutStatusesHaveALimit() = test {
        repeat(LibraryLimits.MAX_CUT_STATUSES) { library.deleteCustomStatus(createStatus("S$it"), BuiltInStatus.FINISHED, cut()).applied() }
        val next = createStatus("Next")
        assertError(429, ApiErrorCode.CUT_STATUS_LIMIT, values = ApiErrorValues(max = LibraryLimits.MAX_CUT_STATUSES)) { library.deleteCustomStatus(next, BuiltInStatus.FINISHED, cut()) }
        assertError(409, ApiErrorCode.CUT_STATUSES_CHANGED) { library.deleteCustomStatus(next, BuiltInStatus.FINISHED, emptyList()) }
        // A cut status doesn't count for the limit of the statuses, but it needs space to come back.
        repeat(LibraryLimits.MAX_CUSTOM_STATUSES - 1) { createStatus("T$it") }
        assertError(429, ApiErrorCode.CUSTOM_STATUS_LIMIT, values = ApiErrorValues(max = LibraryLimits.MAX_CUSTOM_STATUSES)) { library.restoreCustomStatus(cut()[0], cut()) }
        assertError(409, ApiErrorCode.CUT_STATUSES_CHANGED) { library.deleteCutStatus(cut()[0], cut().drop(1)) }
        val change = library.deleteCutStatus(cut()[0], cut()).applied()
        assertEquals(LibraryChange(wing, revision = change.revision, cutStatuses = change.cutStatuses), change)
        library.deleteCustomStatus(next, BuiltInStatus.FINISHED, cut()).applied()
        assertEquals("Next", client.cutStatuses.last().name)
    }

    // The order by hand.

    private fun hasHandOrder(shelfId: String = firstShelf()) = client.shelves.single { it.id == shelfId }.handOrder.isNotEmpty()

    @Test
    fun theOrderByHandComesBack() = test {
        val (a, b, c) = List(3) { add() }
        assertError(409, ApiErrorCode.SHELF_CHANGED) { library.restoreShelfOrder(firstShelf()) }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.restoreShelfOrder("x") }
        library.reorderShelf(firstShelf(), listOf(a, b, c)).applied()
        assertFalse(hasHandOrder())
        // The second order doesn't replace the one of the user.
        library.reorderShelf(firstShelf(), listOf(c, a, b)).applied()
        library.reorderShelf(firstShelf(), listOf(b, c, a)).applied()
        assertTrue(hasHandOrder())
        library.renameShelf(firstShelf(), "Poetry").applied()
        assertTrue(hasHandOrder())
        library.restoreShelfOrder(firstShelf()).applied()
        assertEquals(listOf(a, b, c), itemsOf(firstShelf()))
        assertFalse(hasHandOrder())

        library.reorderShelf(firstShelf(), listOf(c, b, a)).applied()
        library.reorderShelf(firstShelf(), listOf(a, b, c)).applied()
        assertFalse(hasHandOrder())
    }

    /** From then on, the order is the one of the user again. */
    @Test
    fun aChangeByHandEndsTheOldOrder() = test {
        val other = addShelf()
        val (a, b) = List(2) { add() }
        val c = add(shelf(other))
        val changes = listOf<suspend () -> Unit>(
            { move(a, shelf(), index = client.shelves[0].itemIds.indexOf(b)) },
            { move(c, shelf(), index = 0) },
            { move(c, shelf(other), index = 0) },
            { put(b) },
            { takeBack(b) },
            { put(c) },
        )
        for ((number, change) in changes.withIndex()) {
            // The last book stands on the other shelf.
            val tidied = if (number == changes.lastIndex) other.also { add(shelf(other)) } else firstShelf()
            library.reorderShelf(tidied, itemsOf(tidied).reversed()).applied()
            if (itemsOf(tidied).size > 1) assertTrue(hasHandOrder(tidied), "$number")
            change()
            assertFalse(hasHandOrder(tidied), "$number")
        }
    }

    // Revisions. Two clients of one account start from the same state.

    @Test
    fun revisionIncreasesByOneForEachStoredChange() = test {
        assertEquals(0, client.revision)
        val item = add()
        assertEquals(1, client.revision)
        // The same status again also counts.
        assertEquals(2, library.setStatus(item, unread).applied().revision)
        assertError(404, ApiErrorCode.NOT_FOUND) { library.setStatus("x", unread) }
        assertEquals(2, library.getLibrary().revision)
    }

    /** The tag of a library that has the same content, and only this one, gives no new answer. */
    @Test
    fun loadsTheLibraryOnlyWhenItChanged() = test {
        val item = add()
        val record = newRecord("Old")
        library.addItem(record, ItemTarget(cart, index = 0)).change.applied()
        val first = assertNotNull(library.loadLibrary(null))
        assertSameLibrary(client, first.library)
        var tag = assertNotNull(first.tag)
        assertNull(library.loadLibrary(tag))
        assertNotNull(library.loadLibrary("W/\"other\""))

        suspend fun assertChanged(change: suspend () -> Unit) {
            change()
            val next = assertNotNull(library.loadLibrary(tag))
            assertNotEquals(tag, next.tag)
            tag = assertNotNull(next.tag)
            assertNull(library.loadLibrary(tag))
        }
        assertChanged { library.setPrivateNotes(item, PrivateNotesRequest("Only for me")).applied() }
        assertChanged { put(item) }
        assertChanged { takeBack(item) }
        assertChanged { put(item) }
        assertChanged { library.emptyCrate(listOf(item)).applied() }
        // The revision stays the same.
        assertChanged { rename(record, "New") }

        // Another account with the tag of this one.
        gateway.registerReader("bob", wing)
        assertNotNull(library.loadLibrary(tag))
        gateway.auth.login(LoginRequest("ann", "correct horse"))
        assertNull(library.loadLibrary(tag))
    }

    @Test
    fun secondClientReloadsAfterAddOfFirstClient() = test {
        val other = client
        val first = add()

        // The second client doesn't have the first item. Without the revision, its shelf would have an unknown ID.
        val record = newRecord()
        val second = library.addItem(record, ItemTarget(shelf(), index = 1))
        assertEquals(ApplyResult.ReloadNeeded, other.with(second.change))
        second.change.applied()
        assertEquals(listOf(first, second.itemId), itemsOf(firstShelf()))
    }

    @Test
    fun secondClientReloadsAfterMoveOfUnknownShelf() = test {
        val other = client
        val old = firstShelf()
        addShelf()
        val change = library.moveShelf(old, index = 1).applied()
        assertEquals(ApplyResult.ReloadNeeded, other.with(change))
        assertSameLibrary(client, library.getLibrary())
    }

    @Test
    fun reversedResponsesNeedReload() = test {
        val start = client
        val first = library.createShelf("A", index = 0).change
        val second = library.createShelf("B", index = 0).change
        assertEquals(ApplyResult.ReloadNeeded, start.with(second))
        first.applied()
        second.applied()
        // The change is already in the library.
        assertEquals(ApplyResult.ReloadNeeded, client.with(first))
    }

    @Test
    fun changeHasRecordOfNewItemOnly() = test {
        val record = newRecord()
        val added = library.addItem(record, ItemTarget(cart, index = 0))
        assertEquals(listOf(record), added.change.applied().recordIds())
        assertEquals(record, item(added.itemId).recordId)

        assertEquals(emptyList(), move(added.itemId, shelf(), index = 0).recordIds())
        assertEquals(listOf(record), client.recordIds())
        put(added.itemId)
        assertEquals(listOf(record), client.recordIds())
        library.emptyCrate(listOf(added.itemId)).applied()
        assertEquals(emptyList(), client.recordIds())
    }

    // Order of the checks: session, values, IDs, state.

    @Test
    fun reportsFirstErrorInDocumentedOrder() = test {
        val wish = add(cart)
        // A wrong value and an unknown ID.
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.addRead("x", ReadRequest("2020", ratingQuarters = 41)) }
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.moveItem("x", ItemTarget(cart, index = -1)) }
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.renameShelf("x", " ") }
        // A wrong value and a wrong state.
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.addRead(wish, ReadRequest("tomorrow")) }
        // An unknown ID and a wrong state.
        assertError(404, ApiErrorCode.NOT_FOUND) { library.setStatus(wish, StatusRef.Custom("x")) }
        assertError(404, ApiErrorCode.NOT_FOUND) { library.deleteShelf(firstShelf(), moveItemsToShelfId = "x") }
        // No session and a wrong value.
        gateway.auth.logout()
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { library.renameShelf("x", " ") }
        gateway.auth.login(LoginRequest("ann", "correct horse"))
    }

    // Accounts.

    @Test
    fun libraryHasTheIdOfItsAccount() = test {
        val ann = gateway.auth.me().id
        assertEquals(ann, client.accountId)
        add()
        assertEquals(ann, client.accountId)

        val bob = gateway.registerReader("bob", wing).id
        assertNotEquals(ann, bob)
        assertEquals(bob, library.getLibrary().accountId)

        gateway.auth.login(LoginRequest("ann", "correct horse"))
        assertEquals(ann, library.getLibrary().accountId)
    }

    @Test
    fun entitiesOfAnotherAccountDoNotExist() = test {
        val item = add()
        val line = addLine(item)
        val readId = addRead(item, "2020")
        val shelfId = firstShelf()
        val status = library.createCustomStatus(CustomStatusRequest("A", "#aabbcc")).also { it.change.applied() }.statusId

        val delivery = readyDelivery(1)
        gateway.registerReader("bob", wing)
        val calls = listOf<suspend () -> Unit>(
            { library.moveItem(item, ItemTarget(cart, 0)) },
            { library.removeItem(item) },
            { library.putInCrate(item, emptyList()) },
            { library.setStatus(item, read) },
            { library.setFormat(item, null) },
            { library.addRead(item, ReadRequest("2020")) },
            { library.updateRead(readId, UpdateReadRequest(ReadRequest("2020"), ReadRequest())) },
            { library.crossOutRead(readId) },
            { library.restoreLine(line) },
            { library.rubOutLine(line) },
            { library.renameShelf(shelfId, "S") },
            { library.moveShelf(shelfId, 0) },
            { library.reorderShelf(shelfId, listOf(item)) },
            { library.deleteShelf(shelfId) },
            { library.updateCustomStatus(status, CustomStatusRequest("A", "#aabbcc")) },
            { library.deleteCustomStatus(status, BuiltInStatus.FINISHED) },
            { library.restoreShelfOrder(shelfId) },
            { library.settleDelivery(delivery.id, listOf(SettledLine(delivery.lines[0].id, correctedText = "x"))) },
            { library.stopDelivery(delivery.id) },
            { library.postponeDelivery(delivery.id) },
            { library.takeFromDelivery(delivery.id, TakeFromDeliveryRequest(listOf(delivery.lines[0].id), ItemTarget(cart, 0))) },
            { library.bringBackDelivery(delivery.id) },
            { library.finishDelivery(delivery.id) },
            { library.dropDeliveryLines(delivery.id, listOf(delivery.lines[0].id)) },
        )
        for (call in calls) assertError(404, ApiErrorCode.NOT_FOUND) { call() }
        assertError(409, ApiErrorCode.CRATE_CHANGED) { library.emptyCrate(listOf(item)) }

        // Two accounts can have the same edition.
        library.addItem(client.items.single().recordId, ItemTarget(cart, 0))
        gateway.auth.login(LoginRequest("ann", "correct horse"))
    }

    // The lists of new things that wait for a place.

    private fun delivery(id: String): Delivery = client.deliveries.single { it.id == id }
    private fun DeliveryLine.found(recordId: String) = SettledLine(id, result = LineResult(text, DeliveryLineState.FOUND, recordId))
    private fun DeliveryLine.result(state: DeliveryLineState) = SettledLine(id, result = LineResult(text, state))

    private suspend fun newDelivery(key: String, vararg texts: String): Delivery =
        library.createDelivery(key, texts.toList()).also { it.change.applied() }.let { delivery(it.deliveryId) }

    /** A delivery that is ready, with [count] things that wait. */
    private suspend fun readyDelivery(count: Int, key: String = "key"): Delivery {
        val delivery = newDelivery(key, *Array(count) { "$it" })
        library.settleDelivery(delivery.id, delivery.lines.map { it.found(newRecord()) }).applied()
        return delivery(delivery.id)
    }

    private suspend fun take(delivery: Delivery, place: ItemPlace, trays: List<Int> = emptyList(), index: Int = 0, canComeBack: Boolean = false) =
        library.takeFromDelivery(delivery.id, TakeFromDeliveryRequest(delivery.lines.map { it.id }, ItemTarget(place, index), trays, canComeBack))
            .also { it.change.applied() }

    @Test
    fun aDeliveryIsReadyWhenItsSearchIsComplete() = test {
        val delivery = newDelivery("key", " a ", "b", "c")
        assertEquals(listOf("a", "b", "c"), delivery.lines.map { it.text })
        // The same key is the same delivery.
        assertEquals(delivery.id, library.createDelivery("key", listOf("other")).also { it.change.applied() }.deliveryId)
        val (a, b, c) = delivery.lines
        val record = newRecord()
        library.settleDelivery(delivery.id, listOf(a.found(record), b.result(DeliveryLineState.NOT_FOUND))).applied()
        assertFalse(delivery(delivery.id).ready)
        val early = TakeFromDeliveryRequest(listOf(a.id), ItemTarget(shelf(), 0))
        assertError(409, ApiErrorCode.DELIVERY_SEARCHING) { library.takeFromDelivery(delivery.id, early) }
        library.settleDelivery(delivery.id, listOf(c.found(record))).applied()
        assertTrue(delivery(delivery.id).ready)
        assertEquals(listOf(DeliveryLineState.FOUND, DeliveryLineState.NOT_FOUND, DeliveryLineState.TWICE), delivery(delivery.id).lines.map { it.state })
        assertEquals(kindOfWing to record, delivery(delivery.id).lines.first().let { it.kind to it.recordId })

        // The other line gets the thing when the first one is struck out.
        library.dropDeliveryLines(delivery.id, listOf(a.id, b.id)).applied()
        assertEquals(DeliveryLineState.FOUND, delivery(delivery.id).lines.single().state)
        assertError(409, ApiErrorCode.DELIVERY_CHANGED) { library.dropDeliveryLines(delivery.id, listOf(a.id)) }
        library.dropDeliveryLines(delivery.id, listOf(c.id)).applied()
        assertEquals(emptyList(), client.deliveries)
    }

    @Test
    fun stopEndsTheSearchOfADelivery() = test {
        val delivery = newDelivery("key", "a", "b")
        val (a, b) = delivery.lines
        library.stopDelivery(delivery.id).applied()
        assertEquals(true to listOf(DeliveryLineState.STOPPED, DeliveryLineState.STOPPED), delivery(delivery.id).let { it.ready to it.lines.map { line -> line.state } })
        // A corrected line gets its result, and a late one has no effect.
        library.settleDelivery(delivery.id, listOf(SettledLine(a.id, "aa", LineResult("aa", DeliveryLineState.NOT_AVAILABLE)), b.found(newRecord()))).applied()
        assertEquals(listOf(DeliveryLineState.NOT_AVAILABLE, DeliveryLineState.STOPPED), delivery(delivery.id).lines.map { it.state })
        assertError(404, ApiErrorCode.EDITION_NOT_FOUND) { library.settleDelivery(delivery.id, listOf(b.found("00000000-0000-4000-8000-000000000000"))) }
    }

    @Test
    fun laterPutsADeliveryBehindTheOthers() = test {
        val ids = List(3) { newDelivery("key$it", "a").id }
        assertEquals(ids, client.deliveries.map { it.id })
        library.postponeDelivery(ids[0]).applied()
        assertEquals(listOf(ids[1], ids[2], ids[0]), client.deliveries.map { it.id })
    }

    @Test
    fun allOfADeliveryComesBackUntilTheTrolleyLeaves() = test {
        val old = add()
        val delivery = readyDelivery(3)
        take(delivery, shelf(), canComeBack = true)
        val (a, b, c) = delivery(delivery.id).lines.map { assertNotNull(it.itemId) }
        assertEquals(delivery.lines.map { it.id }, listOf(a, b, c))
        assertEquals(listOf(a, b, c, old), itemsOf(firstShelf()))
        // The reader changed this one, so it stays.
        library.setStatus(b, read).applied()
        library.bringBackDelivery(delivery.id).applied()
        assertEquals(listOf(b, old), itemsOf(firstShelf()))
        assertEquals(List(2) { DeliveryLineState.FOUND }, delivery(delivery.id).lines.map { it.state })
        assertError(409, ApiErrorCode.DELIVERY_CHANGED) { library.bringBackDelivery(delivery.id) }

        take(delivery(delivery.id), cart, trays = listOf(0, 1), canComeBack = true)
        assertEquals(listOf(0, 1), client.cartTrays)
        library.finishDelivery(delivery.id).applied()
        assertEquals(emptyList(), client.deliveries)
        assertEquals(2, client.cart.size)
        assertError(404, ApiErrorCode.NOT_FOUND) { library.bringBackDelivery(delivery.id) }
    }

    @Test
    fun allToTheWheelNeedsTheWishlistThatTheUserSaw() = test {
        add(cart)
        val delivery = readyDelivery(2)
        assertError(409, ApiErrorCode.DELIVERY_CHANGED, ApiErrorReason.WISHLIST_CHANGED) { take(delivery, cart, trays = listOf(0, 0), index = 0) }
        assertError(409, ApiErrorCode.DELIVERY_CHANGED, ApiErrorReason.WISHLIST_CHANGED) { take(delivery, cart, trays = listOf(2, 2), index = 1) }
        assertError(400, ApiErrorCode.BAD_REQUEST, ApiErrorReason.WRONG_TRAY) { take(delivery, cart, trays = listOf(0, 2), index = 1) }
        take(delivery, cart, trays = listOf(0, 1), index = 1)
        assertEquals(listOf(0, 0, 1), client.cartTrays)
    }

    @Test
    fun aThingThatIsHereAlreadyGetsNoSecondPlace() = test {
        val delivery = readyDelivery(2)
        library.addItem(assertNotNull(delivery.lines[1].recordId), ItemTarget(cart, 0)).change.applied()
        // It got its place in another way, so nothing waits for it.
        assertEquals(listOf(delivery.lines[0].id), delivery(delivery.id).lines.map { it.id })
        val owned = newDelivery("again", "x")
        library.settleDelivery(owned.id, listOf(owned.lines.single().found(client.items.single().recordId))).applied()
        assertEquals(setOf(owned.lines.single().id), client.linesHereAlready(delivery(owned.id)))
        assertEquals(listOf(owned.lines.single().id), take(delivery(owned.id), shelf()).skippedLineIds)
        assertEquals(1, client.items.size)
        take(delivery(delivery.id), ItemPlace.Crate)
        assertEquals(1, client.crate.size)
    }

    @Test
    fun theLinesThatWaitHaveALimit() = test {
        assertError(400, ApiErrorCode.BAD_REQUEST) { library.createDelivery("large", List(LibraryLimits.MAX_LINES_OF_LIST + 1) { "$it" }) }
        repeat(LibraryLimits.MAX_DELIVERY_LINES / LibraryLimits.MAX_LINES_OF_LIST) { list ->
            library.createDelivery("key$list", List(LibraryLimits.MAX_LINES_OF_LIST) { "$it" }).change.applied()
        }
        assertError(429, ApiErrorCode.DELIVERY_FULL, values = ApiErrorValues(max = LibraryLimits.MAX_DELIVERY_LINES)) { library.createDelivery("last", listOf("1")) }
    }
}
