package io.github.mr3zee.artlibrary.client.suite

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.friends.WingSharing
import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.SetCopiesRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.Wings
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.wingOf
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull

/** The rules for the wings of an account, and for what one wing knows about another one. */
abstract class WingsApiSuite : GatewaySuite() {
    /** @param wings the wings that the instance has */
    protected abstract fun newGateway(wings: Set<Wing>): GatewayApi

    private val cart = ItemPlace.Cart

    private fun test(wings: Set<Wing> = Wing.entries.toSet(), block: suspend GatewayApi.() -> Unit) = run {
        val gateway = newGateway(wings)
        gateway.auth.register(RegisterRequest("ann", PASSWORD, "Ann"))
        gateway.block()
    }

    private suspend fun GatewayApi.newRecord(kind: ItemKind): String = when (kind) {
        ItemKind.BOOK -> books.createManual(ManualBookRequest("B")).id
        ItemKind.FILM -> records.createManual(ManualRecordRequest("F", details = RecordDetails.Film())).id
        ItemKind.SERIES -> records.createManual(ManualRecordRequest("S", details = RecordDetails.Series())).id
        ItemKind.GAME -> records.createManual(ManualRecordRequest("G", details = RecordDetails.Game())).id
    }

    private suspend fun GatewayApi.addToCart(kind: ItemKind): String =
        library(wingOf(kind)).addItem(newRecord(kind), ItemTarget(cart, 0)).itemId

    /** Everything that a client can see of an error. */
    private suspend fun errorOf(call: suspend () -> Any?): Triple<Int?, ApiErrorCode?, String?> {
        val e = assertFailsWith<GatewayException> { call() }
        return Triple(e.status, e.error?.code, e.error?.message)
    }

    // The list.

    @Test
    fun aNewAccountHasNoWing() = test {
        assertEquals(Wings(opened = emptyList(), openable = Wing.entries), wings.getWings())
        for (wing in Wing.entries) assertError(404, ApiErrorCode.NOT_FOUND) { library(wing).getLibrary() }
    }

    @Test
    fun opensEachWingAsTheLastRoom() = test {
        assertEquals(Wings(listOf(Wing.GAMES), listOf(Wing.BOOKS, Wing.VIDEO)), wings.openWing(Wing.GAMES))
        wings.openWing(Wing.BOOKS)
        val all = wings.openWing(Wing.VIDEO)
        assertEquals(Wings(listOf(Wing.GAMES, Wing.BOOKS, Wing.VIDEO), emptyList()), all)
        assertEquals(all, wings.getWings())
        for (wing in Wing.entries) {
            val library = library(wing).getLibrary()
            assertEquals(wing, library.wing)
            assertEquals(1, library.shelves.size)
            assertEquals(emptyList(), library.items)
        }
    }

    @Test
    fun openingAWingTwiceChangesNothing() = test {
        wings.openWing(Wing.VIDEO)
        wings.openWing(Wing.BOOKS)
        addToCart(ItemKind.FILM)
        val before = library(Wing.VIDEO).loadLibrary(null)
        val order = wings.getWings()
        assertEquals(order, wings.openWing(Wing.VIDEO))
        assertEquals(before, library(Wing.VIDEO).loadLibrary(null))
    }

    @Test
    fun theOrderHasEachWingExactlyOnce() = test {
        assertEquals(emptyList(), wings.reorderWings(emptyList()).opened)
        for (wing in Wing.entries) wings.openWing(wing)
        val order = listOf(Wing.VIDEO, Wing.GAMES, Wing.BOOKS)
        assertEquals(Wings(order, emptyList()), wings.reorderWings(order))
        for (wrong in listOf(emptyList(), order.take(2), order + Wing.BOOKS, listOf(Wing.VIDEO, Wing.VIDEO, Wing.BOOKS))) {
            assertError(409, ApiErrorCode.WINGS_CHANGED) { wings.reorderWings(wrong) }
        }
        assertEquals(order, wings.getWings().opened)
    }

    @Test
    fun theOrderHasNoWingThatIsNotOpened() = test(setOf(Wing.BOOKS, Wing.VIDEO)) {
        wings.openWing(Wing.BOOKS)
        val closed = errorOf { wings.reorderWings(listOf(Wing.BOOKS, Wing.GAMES)) }
        assertEquals(closed, errorOf { wings.reorderWings(listOf(Wing.BOOKS, Wing.VIDEO)) })
        assertEquals(409 to ApiErrorCode.WINGS_CHANGED, closed.first to closed.second)
    }

    // The wings that friends see.

    private suspend fun GatewayApi.sharedWings(): Map<Wing, Boolean> = sharing.getSharing().wings.associate { it.wing to it.isShared }

    @Test
    fun friendsSeeANewWingAtOnce() = test {
        assertEquals(emptyList(), sharing.getSharing().wings)
        val order = listOf(Wing.GAMES, Wing.BOOKS, Wing.VIDEO)
        for (count in 1..order.size) {
            wings.openWing(order[count - 1])
            assertEquals(order.take(count).map { WingSharing(it, isShared = true) }, sharing.getSharing().wings)
        }
        wings.reorderWings(order.reversed())
        assertEquals(order.reversed(), sharing.getSharing().wings.map { it.wing })
    }

    @Test
    fun closesEachWingForFriendsAndOpensItAgain() = test {
        for (wing in Wing.entries) wings.openWing(wing)
        val start = sharing.getSharing()
        val libraries = Wing.entries.map { library(it).loadLibrary(null) }
        for (wing in Wing.entries) {
            val closed = sharing.setWingShared(wing, false)
            assertEquals(start.copy(wings = Wing.entries.map { WingSharing(it, isShared = it != wing) }), closed)
            assertEquals(closed, sharing.setWingShared(wing, false))
            assertEquals(closed, sharing.getSharing())
            assertEquals(start, sharing.setWingShared(wing, true))
        }
        // The rooms of the owner stay as they are.
        assertEquals(libraries, Wing.entries.map { library(it).loadLibrary(null) })
        assertEquals(Wing.entries, wings.getWings().opened)
    }

    @Test
    fun aClosedWingStaysClosedWhenAnotherOneOpensOrTheOrderChanges() = test {
        wings.openWing(Wing.BOOKS)
        sharing.setWingShared(Wing.BOOKS, false)
        wings.openWing(Wing.BOOKS)
        wings.openWing(Wing.VIDEO)
        wings.reorderWings(listOf(Wing.VIDEO, Wing.BOOKS))
        assertEquals(mapOf(Wing.VIDEO to true, Wing.BOOKS to false), sharedWings())
    }

    @Test
    fun onlyAnOpenedWingOpensForFriends() = test(setOf(Wing.BOOKS, Wing.VIDEO)) {
        wings.openWing(Wing.BOOKS)
        val errors = listOf(Wing.VIDEO, Wing.GAMES).flatMap { wing -> listOf(true, false).map { errorOf { sharing.setWingShared(wing, it) } } }
        assertEquals(setOf(Triple<Int?, ApiErrorCode?, String?>(404, ApiErrorCode.NOT_FOUND, "This doesn't exist.")), errors.toSet())
        assertEquals(mapOf(Wing.BOOKS to true), sharedWings())
    }

    // A wing that isn't there.

    @Test
    fun aWingThatTheInstanceDoesNotHaveIsAsOneThatIsNotOpened() = test(setOf(Wing.BOOKS, Wing.VIDEO)) {
        wings.openWing(Wing.BOOKS)
        assertEquals(Wings(listOf(Wing.BOOKS), listOf(Wing.VIDEO)), wings.getWings())
        val film = newRecord(ItemKind.FILM)
        val closed = listOf(Wing.VIDEO, Wing.GAMES).map { wing ->
            listOf(
                errorOf { library(wing).getLibrary() },
                errorOf { library(wing).loadLibrary("\"x\"") },
                errorOf { library(wing).addItem(film, ItemTarget(cart, 0)) },
                errorOf { library(wing).addItem("x", ItemTarget(cart, 0)) },
                errorOf { library(wing).createShelf("S", 0) },
                errorOf { library(wing).createCustomStatus(CustomStatusRequest("A", "#aabbcc")) },
            )
        } + listOf(listOf(errorOf { wings.openWing(Wing.GAMES) }))
        assertEquals(setOf(Triple<Int?, ApiErrorCode?, String?>(404, ApiErrorCode.NOT_FOUND, "This doesn't exist.")), closed.flatten().toSet())
        assertEquals(Wings(listOf(Wing.BOOKS), listOf(Wing.VIDEO)), wings.getWings())
    }

    // Two wings.

    @Test
    fun aChangeOfOneWingKeepsTheTagAndTheRevisionOfTheOtherOne() = test {
        wings.openWing(Wing.BOOKS)
        wings.openWing(Wing.VIDEO)
        val books = assertNotNull(library(Wing.BOOKS).loadLibrary(null))
        val films = assertNotNull(library(Wing.VIDEO).loadLibrary(null))
        addToCart(ItemKind.FILM)
        library(Wing.VIDEO).createShelf("Late", 0)

        assertNull(library(Wing.BOOKS).loadLibrary(assertNotNull(books.tag)))
        val changed = assertNotNull(library(Wing.VIDEO).loadLibrary(assertNotNull(films.tag)))
        assertEquals(films.library.revision + 2, changed.library.revision)
        // The first change of the books is still the next one.
        assertEquals(books.library.revision + 1, library(Wing.BOOKS).createShelf("S", 0).change.revision)
        // The order of the rooms belongs to no library.
        wings.reorderWings(listOf(Wing.VIDEO, Wing.BOOKS))
        assertNull(library(Wing.VIDEO).loadLibrary(changed.tag))
    }

    @Test
    fun eachWingTakesOnlyItsKinds() = test {
        for (wing in Wing.entries) wings.openWing(wing)
        val records = ItemKind.entries.associateWith { newRecord(it) }
        for (wing in Wing.entries) for ((kind, record) in records) {
            val library = library(wing)
            when {
                wingOf(kind) == wing -> assertEquals(kind, library.addItem(record, ItemTarget(cart, 0)).change.items.single().kind)
                wing == Wing.BOOKS -> assertError(404, ApiErrorCode.EDITION_NOT_FOUND) { library.addItem(record, ItemTarget(cart, 0)) }
                else -> assertError(404, ApiErrorCode.NOT_FOUND) { library.addItem(record, ItemTarget(cart, 0)) }
            }
        }
        val video = library(Wing.VIDEO).getLibrary()
        assertEquals(setOf(ItemKind.FILM, ItemKind.SERIES), video.items.map { it.kind }.toSet())
        assertEquals(video.items.map { it.recordId }.toSet(), video.records.map { it.id }.toSet())
        assertEquals(emptyList(), video.editions)
        val books = library(Wing.BOOKS).getLibrary()
        assertEquals(listOf(records[ItemKind.BOOK]), books.editions.map { it.id })
        assertEquals(emptyList(), books.records)
    }

    @Test
    fun nothingGoesIntoAnotherWing() = test {
        wings.openWing(Wing.BOOKS)
        wings.openWing(Wing.VIDEO)
        val (books, films) = library(Wing.BOOKS) to library(Wing.VIDEO)
        val bookShelf = ItemPlace.OnShelf(books.getLibrary().shelves.single().id)
        val film = films.addItem(newRecord(ItemKind.FILM), ItemTarget(ItemPlace.OnShelf(films.getLibrary().shelves.single().id), 0)).itemId
        val status = books.createCustomStatus(CustomStatusRequest("A", "#aabbcc")).statusId
        val second = films.createShelf("S", 1).shelfId
        val before = listOf(books.getLibrary(), films.getLibrary())
        assertError(404, ApiErrorCode.NOT_FOUND) { films.addItem(newRecord(ItemKind.FILM), ItemTarget(bookShelf, 0)) }
        assertError(404, ApiErrorCode.NOT_FOUND) { films.moveItem(film, ItemTarget(bookShelf, 0)) }
        assertError(404, ApiErrorCode.NOT_FOUND) { films.setStatus(film, StatusRef.Custom(status)) }
        assertError(404, ApiErrorCode.NOT_FOUND) { films.deleteShelf(second, bookShelf.shelfId) }
        assertEquals(before, listOf(books.getLibrary(), films.getLibrary()))
    }

    /** The call has only the ID of the item. So the rule for a new item and its cart must come from the wing of the item. */
    @Test
    fun eachWingRemovesOnlyAnUntouchedItemOfItsCart() = test {
        for (wing in Wing.entries) wings.openWing(wing)
        for (kind in ItemKind.entries) {
            val library = library(wingOf(kind))
            val others = (Wing.entries - wingOf(kind)).map { library(it) }
            val shelf = ItemPlace.OnShelf(library.getLibrary().shelves.single().id)
            val onShelf = library.addItem(newRecord(kind), ItemTarget(shelf, 0)).itemId
            val written = addToCart(kind).also { library.setPrivateNotes(it, PrivateNotesRequest("Mine")) }
            val new = addToCart(kind)
            val before = others.map { it.getLibrary() }
            for (item in listOf(onShelf, written)) assertError(409, ApiErrorCode.ITEM_NOT_NEW) { library.removeItem(item) }
            val change = library.removeItem(new)
            assertEquals(wingOf(kind) to listOf(new), change.wing to change.removedItemIds)
            val after = library.getLibrary()
            assertEquals(true to true, (written in after.cart) to (onShelf in after.shelves.single().itemIds))
            assertEquals(false, after.items.any { it.id == new })
            assertEquals(before, others.map { it.getLibrary() })
        }
    }

    /** The notes of a season are a text of the user too. The copies are no text, so they go away with the item. */
    @Test
    fun aSeriesWithNotesOfASeasonIsNotNew() = test {
        wings.openWing(Wing.VIDEO)
        val library = library(Wing.VIDEO)
        val series = addToCart(ItemKind.SERIES)
        library.setPrivateNotes(series, PrivateNotesRequest("Mine"), season = 2)
        assertError(409, ApiErrorCode.ITEM_NOT_NEW) { library.removeItem(series) }
        assertEquals("Mine", library.getLibrary().items.single().seasons.single().privateNotes)
        val copies = Copies(holdings = listOf(Holding.Video(VideoMedium.DVD)))
        val film = addToCart(ItemKind.FILM).also { library.setCopies(it, SetCopiesRequest(copies, shown = Copies())) }
        assertEquals(listOf(film), library.removeItem(film).removedItemIds)
    }

    /** The routes with an ID have no wing, so the change says which library it belongs to. */
    @Test
    fun aChangeNamesItsWing() = test {
        wings.openWing(Wing.BOOKS)
        wings.openWing(Wing.VIDEO)
        val film = addToCart(ItemKind.FILM)
        assertEquals(Wing.VIDEO, library(Wing.BOOKS).putInCrate(film, emptyList()).wing)
        assertEquals(emptyList(), library(Wing.BOOKS).getLibrary().crate)
        assertEquals(listOf(film), library(Wing.VIDEO).getLibrary().crate.map { it.item.id })
    }

    // Accounts.

    @Test
    fun theWingsOfAnotherAccountDoNotExist() = test {
        wings.openWing(Wing.VIDEO)
        val films = library(Wing.VIDEO)
        val film = addToCart(ItemKind.FILM)
        val tag = assertNotNull(films.loadLibrary(null)).tag
        val shelf = films.getLibrary().shelves.single().id

        auth.register(RegisterRequest("bob", PASSWORD, "Bob"))
        assertEquals(emptyList(), wings.getWings().opened)
        assertError(404, ApiErrorCode.NOT_FOUND) { films.loadLibrary(tag) }
        wings.openWing(Wing.VIDEO)
        assertEquals(emptyList(), assertNotNull(films.loadLibrary(tag)).library.items)
        assertError(404, ApiErrorCode.NOT_FOUND) { films.removeItem(film) }
        assertError(404, ApiErrorCode.NOT_FOUND) { films.renameShelf(shelf, "Mine") }
        wings.openWing(Wing.BOOKS)
        wings.reorderWings(listOf(Wing.BOOKS, Wing.VIDEO))

        auth.login(LoginRequest("ann", PASSWORD))
        assertEquals(listOf(Wing.VIDEO), wings.getWings().opened)
        assertNull(films.loadLibrary(tag))
    }

    @Test
    fun eachCallNeedsASession() = test {
        auth.logout()
        for (call in listOf<suspend () -> Wings>({ wings.getWings() }, { wings.openWing(Wing.BOOKS) }, { wings.reorderWings(emptyList()) })) {
            assertError(401, ApiErrorCode.UNAUTHENTICATED) { val _ = call() }
        }
    }

    private companion object {
        const val PASSWORD = "correct horse"
    }
}
