package io.github.mr3zee.artlibrary.gateway.conformance

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.auth.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.auth.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.GamePart
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.RecordSearchResponse
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.DeliveryLine
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.FinishOpinionRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LineResult
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.SettledLine
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryRequest
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.memory.MemorySeed
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.PasswordLink
import io.github.mr3zee.artlibrary.domain.builtInStatusesOf
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail
import kotlin.time.Clock
import kotlin.time.Instant
import kotlinx.coroutines.runBlocking

/**
 * Sends the same calls to [InMemoryGateway] and to the HTTP client. The HTTP client talks to the real gateway, whose
 * services have a second [InMemoryGateway]. Each call must have the same result or the same error in both.
 *
 * So the tests check the client, the gateway, and the conversions between them. The rules of the library have
 * their tests in `shared/client` and in the services.
 */
class HttpConformanceTest {
    private object FixedClock : Clock {
        override fun now() = Instant.parse("2026-12-22T10:00:00.123456789Z")
    }

    private class Both(private val memory: GatewayApi, private val http: GatewayApi) {
        /** Returns the result. Both calls must succeed. */
        suspend fun <T> same(call: suspend GatewayApi.() -> T): T {
            val expected = memory.call()
            val actual = http.call()
            assertEquals(withoutCoverUrl(expected), withoutCoverUrl(actual))
            return actual
        }

        suspend fun sameError(status: Int, code: ApiErrorCode, call: suspend GatewayApi.() -> Any?) {
            assertEquals(status to code, memory.error(call), "in memory")
            assertEquals(status to code, http.error(call), "over HTTP")
        }

        /** For results that are random. Both calls must succeed. */
        suspend fun <T> each(call: suspend GatewayApi.() -> T): Pair<T, T> = memory.call() to http.call()

        /** The same result, with an own [value] for each one. */
        suspend fun <T, R> eachSame(value: Pair<T, T>, call: suspend GatewayApi.(T) -> R) =
            assertEquals(memory.call(value.first), http.call(value.second))

        /** The same error, with an own [value] for each one. */
        suspend fun <T> eachError(status: Int, code: ApiErrorCode, value: Pair<T, T>, call: suspend GatewayApi.(T) -> Any?) {
            assertEquals(status to code, memory.error { call(value.first) }, "in memory")
            assertEquals(status to code, http.error { call(value.second) }, "over HTTP")
        }

        private suspend fun GatewayApi.error(call: suspend GatewayApi.() -> Any?): Pair<Int?, ApiErrorCode?> = try {
            val result = call()
            fail("The call returned $result")
        } catch (e: GatewayException) {
            e.status to e.error?.code
        }

        /** The in-memory gateway has the image in the URL. */
        private fun withoutCoverUrl(result: Any?): Any? = when (result) {
            is RecordCover -> result.copy(coverUrl = "", smallUrl = "", mediumUrl = "")
            is BookEdition -> result.copy(cover = result.cover?.let { withoutCoverUrl(it) as RecordCover })
            is MediaRecord -> result.copy(cover = result.cover?.let { withoutCoverUrl(it) as RecordCover })
            is RecordSearchResponse -> result.copy(records = result.records.map { withoutCoverUrl(it) as MediaRecord })
            is AddItemResponse -> result.copy(
                change = result.change.copy(
                    editions = result.change.editions.map { withoutCoverUrl(it) as BookEdition },
                    records = result.change.records.map { withoutCoverUrl(it) as MediaRecord },
                ),
            )

            // The items and the records have no order.
            is Library -> result.copy(
                items = result.items.sortedBy { it.id },
                editions = result.editions.map { withoutCoverUrl(it) as BookEdition }.sortedBy { it.id },
                records = result.records.map { withoutCoverUrl(it) as MediaRecord }.sortedBy { it.id },
            )
            else -> result
        }
    }

    private fun conformance(
        seed: MemorySeed = MemorySeed.DEMO,
        mode: RegistrationMode = RegistrationMode.OPEN,
        test: suspend Both.() -> Unit,
    ) {
        fun memory() = InMemoryGateway(seed, signedIn = false, mode, clock = FixedClock, openWings = Wing.entries.toSet())
        val services = MemoryServices(memory())
        RunningGateway(services.catalog, services.library, services.accounts, administration = services.administration, records = services.records).use { gateway ->
            GatewayClient(gateway.url).use { client ->
                runBlocking {
                    val both = Both(memory(), client)
                    if (seed == MemorySeed.DEMO) both.same { auth.login(demoLogin) }
                    both.test()
                }
            }
        }
    }

    private val demoLogin = LoginRequest(InMemoryGateway.DEMO_USER_NAME, InMemoryGateway.DEMO_PASSWORD)
    private val dune = "9780441172719"

    @Test
    fun accounts() = conformance(MemorySeed.EMPTY, RegistrationMode.INVITE) {
        val password = "0123456789"
        assertEquals(false, same { auth.instance() }.hasAccounts)
        sameError(401, ApiErrorCode.UNAUTHENTICATED) { auth.me() }
        same { auth.register(RegisterRequest("first", password, " First ")) }
        same { auth.me() }
        same { auth.updateProfile("New name ✓") }
        assertEquals("New name ✓", same { auth.me() }.displayName)
        sameError(403, ApiErrorCode.WRONG_PASSWORD) { auth.changePassword(ChangePasswordRequest("wrong", password)) }
        same { auth.changePassword(ChangePasswordRequest(password, "new-password")) }
        val invite = same { auth.createInvite() }
        same { auth.logout() }
        same { auth.logout() }
        sameError(401, ApiErrorCode.UNAUTHENTICATED) { auth.me() }

        sameError(401, ApiErrorCode.INVALID_CREDENTIALS) { auth.login(LoginRequest("first", password)) }
        same { auth.login(LoginRequest("first", "new-password")) }
        sameError(404, ApiErrorCode.INVALID_INVITE) { auth.register(RegisterRequest("second", password, "Second")) }
        // A failed registration doesn't end the session.
        same { auth.me() }
        val second = RegisterRequest("second", password, "Second", invite.code)
        sameError(409, ApiErrorCode.USER_NAME_TAKEN) { auth.register(second.copy(userName = "first")) }
        same { auth.register(second) }
        sameError(403, ApiErrorCode.FORBIDDEN) { auth.createInvite() }
        assertEquals(true, same { auth.instance() }.hasAccounts)
    }

    @Test
    fun administrationOfAccounts() = conformance(MemorySeed.EMPTY) {
        val password = "0123456789"
        same { auth.register(RegisterRequest("ann", password, "Ann")) }
        val bob = same { auth.register(RegisterRequest("bob", password, "Bob")) }.id
        sameError(403, ApiErrorCode.FORBIDDEN) { accounts.getAccounts() }
        sameError(403, ApiErrorCode.FORBIDDEN) { accounts.markSeen(Instant.fromEpochSeconds(0)) }
        same { auth.login(LoginRequest("ann", password)) }

        assertEquals(2, same { accounts.getAccounts() }.accounts.size)
        assertEquals(AccountState.OFF, same { accounts.setState(bob, AccountState.OFF) }.accounts.last().state)
        sameError(409, ApiErrorCode.CONFLICT) { accounts.createPasswordLink(bob) }
        same { accounts.setState(bob, AccountState.ACTIVE) }
        sameError(400, ApiErrorCode.BAD_REQUEST) { accounts.setState(bob, AccountState.UNKNOWN) }

        val links = each { accounts.createPasswordLink(bob) }
        assertEquals(links.first.expiresAt, links.second.expiresAt)
        same { accounts.getAccounts() }
        same { accounts.cancelPasswordLink(bob) }
        same { auth.createInvite() }
        val invite = same { accounts.getInvites() }.invites.single()
        assertEquals("ann", invite.createdBy)
        assertEquals(0, same { accounts.cancelInvite(invite.id) }.invites.size)
        sameError(404, ApiErrorCode.NOT_FOUND) { accounts.cancelInvite(invite.id) }
        val codes = each { PasswordLink.parse(accounts.createPasswordLink(bob).link).valueOrNull()!!.code }
        val oneCode = codes.toList().iterator()
        same { auth.usePasswordLink(UsePasswordLinkRequest(oneCode.next(), "new-password")) }
        eachError(404, ApiErrorCode.INVALID_PASSWORD_LINK, codes) { auth.usePasswordLink(UsePasswordLinkRequest(it, "new-password")) }
        assertEquals(same { auth.login(LoginRequest("bob", "new-password")) }, same { auth.me() })
        assertEquals(null, same { auth.removePasswordLetter() }.passwordLinkUsedAt)
        assertEquals(listOf("a", "b"), same { auth.changeOpenedLetters(ChangeOpenedLettersRequest(listOf("b", "a"))) }.ids)
        assertEquals(listOf("a"), same { auth.changeOpenedLetters(ChangeOpenedLettersRequest(gone = listOf("b", "c"))) }.ids)
        assertEquals(listOf("a"), same { auth.openedLetters() }.ids)
        sameError(400, ApiErrorCode.BAD_REQUEST) { auth.changeOpenedLetters(ChangeOpenedLettersRequest(listOf("a b"))) }

        same { auth.login(LoginRequest("ann", password)) }
        for (mode in RegistrationMode.entries.reversed()) same { accounts.setRegistrationMode(mode) }
        same { auth.instance() }
        sameError(409, ApiErrorCode.CONFLICT) { accounts.delete(bob) }
        same { accounts.setState(bob, AccountState.OFF) }
        assertEquals(1, same { accounts.delete(bob) }.accounts.size)
        sameError(404, ApiErrorCode.NOT_FOUND) { accounts.delete(bob) }
    }

    @Test
    fun closedRegistration() = conformance(mode = RegistrationMode.CLOSED) {
        sameError(403, ApiErrorCode.REGISTRATION_CLOSED) {
            auth.register(RegisterRequest("second", "0123456789", "Second"))
        }
    }

    @Test
    fun wings() = conformance {
        val all = same { wings.getWings() }
        assertEquals(Wing.entries, all.opened)
        same { wings.openWing(Wing.GAMES) }
        same { wings.reorderWings(all.opened.reversed()) }
        sameError(409, ApiErrorCode.WINGS_CHANGED) { wings.reorderWings(listOf(Wing.BOOKS)) }

        for (wing in Wing.entries - Wing.BOOKS) {
            val library = same { library(wing).getLibrary() }
            assertTrue(library.records.isNotEmpty() && library.editions.isEmpty())
            val record = if (wing == Wing.VIDEO) "series-10" else "game-50"
            val added = same { library(wing).addItem(record, ItemTarget(ItemPlace.OnShelf(library.shelves[0].id), 1)) }
            sameError(409, ApiErrorCode.ALREADY_IN_LIBRARY) { library(wing).addItem(record, ItemTarget(ItemPlace.Cart, 0)) }
            sameError(404, ApiErrorCode.NOT_FOUND) { library(wing).addItem("no", ItemTarget(ItemPlace.Cart, 0)) }
            sameError(404, ApiErrorCode.NOT_FOUND) { library(wing).addItem(if (wing == Wing.VIDEO) "game-50" else "film-40", ItemTarget(ItemPlace.Cart, 0)) }
            sameError(409, ApiErrorCode.ITEM_NOT_IN_LIBRARY) { library(wing).setFormat(added.itemId, BookFormat.PAPER) }
            // A line of a season, with the facts of the kind.
            val season = if (wing == Wing.VIDEO) 2 else null
            val content = if (wing == Wing.VIDEO) ReadRequest("2020", venue = Venue.HOME) else ReadRequest("2020", extent = PlayExtent.STORY, minutes = 90)
            same { library(wing).finishOpinion(added.itemId, FinishOpinionRequest(content), season) }
            same { library(wing).createShelf("New", 0) }
            same { library(wing).createCustomStatus(CustomStatusRequest("Mine", "#112233")) }
            same { library(wing).putInCrate(added.itemId, emptyList()) }
            same { library(wing).getLibrary() }
        }
        same { library.getLibrary() }
    }

    @Test
    fun items() = conformance {
        val library = same { library.getLibrary() }
        assertTrue(library.items.any { it.reads.isNotEmpty() } && library.editions.isNotEmpty())
        val shelf = library.shelves[0].id
        val withReads = library.items.first { it.reads.isNotEmpty() }.id

        val owned = library.editions.mapNotNull { it.isbn13 }
        val isbn = same { books.search("a", limit = 50) }.firstNotNullOf { it.isbn13?.takeIf { new -> new !in owned } }
        val edition = same { books.lookup(isbn) }
        val added = same { this.library.addItem(edition.id, ItemTarget(ItemPlace.Cart, 0)) }
        assertEquals(listOf(edition), added.change.editions)
        sameError(409, ApiErrorCode.ALREADY_IN_LIBRARY) { this.library.addItem(edition.id, ItemTarget(ItemPlace.Cart, 0)) }
        sameError(404, ApiErrorCode.EDITION_NOT_FOUND) { this.library.addItem("no", ItemTarget(ItemPlace.Cart, 0)) }
        sameError(404, ApiErrorCode.NOT_FOUND) { this.library.addItem(edition.id, ItemTarget(ItemPlace.OnShelf("no"), 0)) }
        sameError(409, ApiErrorCode.ITEM_NOT_IN_LIBRARY) {
            this.library.setStatus(added.itemId, StatusRef.BuiltIn(BuiltInStatus.FINISHED))
        }
        sameError(409, ApiErrorCode.ITEM_NOT_IN_LIBRARY) { this.library.addRead(added.itemId, ReadRequest("2015")) }
        sameError(409, ApiErrorCode.ITEM_NOT_IN_LIBRARY) { this.library.setOpinion(added.itemId, OpinionRequest(16)) }
        same { this.library.setPrivateNotes(added.itemId, PrivateNotesRequest(" Line 1\nLine 2 ✓ ")) }
        same { this.library.moveItem(added.itemId, ItemTarget(ItemPlace.OnShelf(shelf), 1)) }
        for (text in listOf("Text", " ", null)) same { this.library.setPrivateNotes(added.itemId, PrivateNotesRequest(text)) }
        sameError(400, ApiErrorCode.BAD_REQUEST) { this.library.setPrivateNotes(added.itemId, PrivateNotesRequest("a".repeat(10_001))) }
        sameError(404, ApiErrorCode.NOT_FOUND) { this.library.setPrivateNotes("a/b", PrivateNotesRequest("Text")) }
        sameError(409, ApiErrorCode.ITEM_HAS_READS) { this.library.moveItem(withReads, ItemTarget(ItemPlace.Cart, 0)) }
        for (status in builtInStatusesOf(ItemKind.BOOK)) same { this.library.setStatus(added.itemId, StatusRef.BuiltIn(status)) }
        for (format in BookFormat.entries + null) same { this.library.setFormat(added.itemId, format) }

        same { this.library.setOpinion(added.itemId, OpinionRequest(35, " Line 1\nLine 2 ✓ ")) }
        sameError(409, ApiErrorCode.ITEM_HAS_READS) { this.library.moveItem(added.itemId, ItemTarget(ItemPlace.Cart, 0)) }
        same { this.library.setOpinion(added.itemId, OpinionRequest(review = "Text")) }
        same { this.library.setOpinion(added.itemId, OpinionRequest(4, " ")) }
        same { this.library.setOpinion(added.itemId, OpinionRequest()) }
        same { this.library.setOpinion(added.itemId, OpinionRequest(16)) }
        sameError(404, ApiErrorCode.NOT_FOUND) { this.library.setOpinion("a/b", OpinionRequest(16)) }

        val read = same { this.library.addRead(added.itemId, ReadRequest("2015-03", 35, " Line 1\nLine 2 ✓ ")) }
        same { this.library.addRead(added.itemId, ReadRequest("2016")) }
        same { this.library.updateRead(read.readId, UpdateReadRequest(ReadRequest("2017-01-31", review = " "), ReadRequest())) }
        val undated = same { this.library.addRead(added.itemId, ReadRequest(review = "Long ago")) }
        same { this.library.addRead(added.itemId, ReadRequest()) }
        same { this.library.updateRead(read.readId, UpdateReadRequest(ReadRequest(), ReadRequest("2017-01-31"))) }
        same { this.library.updateRead(undated.readId, UpdateReadRequest(ReadRequest("2014"), ReadRequest(review = "Long ago"))) }
        same { this.library.crossOutRead(read.readId) }
        sameError(404, ApiErrorCode.NOT_FOUND) { this.library.crossOutRead(read.readId) }
        same { this.library.setOpinion(added.itemId, OpinionRequest(8, shown = Opinion(9, "Other"))) }
        same { this.library.finishOpinion(added.itemId, FinishOpinionRequest(ReadRequest("2018", 8), shown = Opinion(8))) }
        same { this.library.setOpinion(added.itemId, OpinionRequest(12)) }
        same { this.library.finishOpinion(added.itemId, FinishOpinionRequest(ReadRequest("2019"), shown = Opinion(9, "Other"))) }
        same { this.library.setPrivateNotes(added.itemId, PrivateNotesRequest("Text", shown = "Other")) }
        same { this.library.setPrivateNotes(added.itemId, PrivateNotesRequest(null, shown = "Other")) }
        val lines = same { this.library.getLibrary() }.items.single { it.id == added.itemId }.crossedOut
        assertEquals(CrossedOutKind.entries.toSet(), lines.map { it.kind }.toSet())
        for (line in lines.dropLast(1)) same { this.library.restoreLine(line.id) }
        same { this.library.rubOutLine(lines.last().id) }
        sameError(404, ApiErrorCode.NOT_FOUND) { this.library.rubOutLine(lines.last().id) }
        sameError(404, ApiErrorCode.NOT_FOUND) { this.library.restoreLine("a/b") }
        sameError(409, ApiErrorCode.ITEM_NOT_NEW) { this.library.removeItem(added.itemId) }
        val wish = library.items.first { it.place == ItemPlace.Cart && it.privateNotes == null && it.crossedOut.isEmpty() }.id
        same { this.library.removeItem(wish) }
        sameError(404, ApiErrorCode.NOT_FOUND) { this.library.removeItem("a/b?c#d ü") }
        same { this.library.getLibrary() }
        // Each side has its own tag.
        val (inMemory, overHttp) = each { this.library.loadLibrary(null)?.tag }
        assertTrue(inMemory != null && overHttp != null)
        eachSame(inMemory to overHttp) { tag -> this.library.loadLibrary(tag) }
    }

    @Test
    fun shelvesAndStatuses() = conformance {
        val before = same { library.getLibrary() }
        val shelf = before.shelves[0]
        val created = same { library.createShelf(" Poems & more ", 1) }
        same { library.renameShelf(created.shelfId, "Poems") }
        same { library.moveShelf(created.shelfId, Int.MAX_VALUE) }
        same { library.reorderShelf(shelf.id, shelf.itemIds.reversed()) }
        sameError(409, ApiErrorCode.SHELF_CHANGED) { library.reorderShelf(shelf.id, shelf.itemIds.drop(1)) }
        sameError(409, ApiErrorCode.SHELF_NOT_DELETABLE) { library.deleteShelf(shelf.id) }
        sameError(400, ApiErrorCode.BAD_REQUEST) { library.deleteShelf(shelf.id, shelf.id) }
        same { library.restoreShelfOrder(shelf.id) }
        sameError(409, ApiErrorCode.SHELF_CHANGED) { library.restoreShelfOrder(shelf.id) }
        val label = same { library.deleteShelf(shelf.id, created.shelfId) }.oldShelves!!.single().id
        sameError(409, ApiErrorCode.OLD_SHELVES_CHANGED) { library.restoreShelf(label, 1, emptyList()) }
        same { library.restoreShelf(label, 1, listOf(label)) }
        val again = same { library.deleteShelf(label, created.shelfId) }.oldShelves!!.single().id
        same { library.restoreShelf(again, null, listOf(again)) }
        val last = same { library.deleteShelf(again, created.shelfId) }.oldShelves!!.single().id
        sameError(409, ApiErrorCode.OLD_SHELVES_CHANGED) { library.deleteOldShelf(last, emptyList()) }
        same { library.getLibrary() }
        same { library.deleteOldShelf(last, listOf(last)) }
        val empty = same { library.createShelf("Empty", 0) }
        same { library.deleteShelf(empty.shelfId) }

        val status = same { library.createCustomStatus(CustomStatusRequest("Lent", "#AABBCC")) }
        same { library.setStatus(shelf.itemIds[0], StatusRef.Custom(status.statusId)) }
        same { library.updateCustomStatus(status.statusId, CustomStatusRequest("Lent out", "#000000")) }
        val cut = same { library.deleteCustomStatus(status.statusId, BuiltInStatus.DROPPED) }.cutStatuses!!.single().id
        same { library.getLibrary() }
        same { library.restoreCustomStatus(cut, listOf(cut)) }
        val cutAgain = same { library.deleteCustomStatus(cut, BuiltInStatus.DROPPED) }.cutStatuses!!.single().id
        sameError(409, ApiErrorCode.CUT_STATUSES_CHANGED) { library.deleteCutStatus(cutAgain, emptyList()) }
        same { library.deleteCutStatus(cutAgain, listOf(cutAgain)) }
        sameError(404, ApiErrorCode.NOT_FOUND) { library.deleteCustomStatus(status.statusId, BuiltInStatus.DROPPED) }
        repeat(20 - before.customStatuses.size) {
            same { library.createCustomStatus(CustomStatusRequest("Status $it", "#112233")) }
        }
        sameError(429, ApiErrorCode.CUSTOM_STATUS_LIMIT) {
            library.createCustomStatus(CustomStatusRequest("One more", "#112233"))
        }
        same { library.getLibrary() }
    }

    @Test
    fun deliveries() = conformance {
        val texts = listOf(" 1 ", "2", "3", "4")
        val id = same { library.createDelivery("key", texts) }.deliveryId
        same { library.createDelivery("key", texts) }
        sameError(400, ApiErrorCode.BAD_REQUEST) { library.createDelivery("key", emptyList()) }
        val (a, b, c, d) = same { library.getLibrary() }.deliveries.single().lines
        val records = List(2) { same { books.createManual(ManualBookRequest("Waiting $it")) }.id }
        fun DeliveryLine.found(record: String) = SettledLine(this.id, result = LineResult(text, DeliveryLineState.FOUND, record))
        same { library.settleDelivery(id, listOf(a.found(records[0]), b.found(records[1]), c.found(records[1]))) }
        sameError(404, ApiErrorCode.EDITION_NOT_FOUND) { library.settleDelivery(id, listOf(d.found("missing"))) }
        val target = ItemTarget(ItemPlace.Cart, 0)
        sameError(409, ApiErrorCode.DELIVERY_SEARCHING) { library.takeFromDelivery(id, TakeFromDeliveryRequest(listOf(a.id), target)) }
        same { library.stopDelivery(id) }
        same { library.settleDelivery(id, listOf(SettledLine(d.id, "44", LineResult("44", DeliveryLineState.NOT_AVAILABLE)))) }
        sameError(409, ApiErrorCode.DELIVERY_CHANGED) { library.settleDelivery(id, listOf(SettledLine(a.id, "x"))) }
        val other = same { library.createDelivery("other", listOf("5")) }.deliveryId
        assertEquals(listOf(other, id), same { library.postponeDelivery(id) }.deliveryOrder)

        val wishlist = same { library.getLibrary() }.cart.size
        val tray = same { library.getLibrary() }.cartTrays.last()
        val all = TakeFromDeliveryRequest(listOf(a.id, b.id), ItemTarget(ItemPlace.Cart, wishlist), listOf(tray, tray + 1), canComeBack = true)
        sameError(409, ApiErrorCode.DELIVERY_CHANGED) { library.takeFromDelivery(id, all.copy(target = target)) }
        same { library.takeFromDelivery(id, all) }
        same { library.getLibrary() }
        same { library.bringBackDelivery(id) }
        sameError(409, ApiErrorCode.DELIVERY_CHANGED) { library.bringBackDelivery(id) }
        same { library.takeFromDelivery(id, TakeFromDeliveryRequest(listOf(b.id), ItemTarget(ItemPlace.Crate, 0))) }
        same { library.dropDeliveryLines(id, listOf(a.id)) }
        sameError(409, ApiErrorCode.DELIVERY_CHANGED) { library.dropDeliveryLines(id, listOf(a.id)) }
        same { library.finishDelivery(id) }
        for (missing in listOf("missing", "a/b")) sameError(404, ApiErrorCode.NOT_FOUND) { library.finishDelivery(missing) }
        same { library.getLibrary() }
    }

    @Test
    fun books() = conformance {
        same { books.lookup("0-441-17271-7") }
        sameError(404, ApiErrorCode.EDITION_NOT_FOUND) { books.lookup("9780000000002") }
        val found = same { books.search("dune") }
        assertEquals(1, same { books.search("a", limit = 1) }.size)
        assertEquals(emptyList(), same { books.search("no & such = book?") })
        same { books.importBook(ImportBookRequest(found.first().source, found.first().sourceKey)) }
        sameError(404, ApiErrorCode.EDITION_NOT_FOUND) {
            books.importBook(ImportBookRequest(BookSource.OPEN_LIBRARY, "OL999999999M"))
        }

        val png = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) + ByteArray(100_000)
        val cover = same { books.uploadCover(png, "image/png") }
        assertEquals("/api/v1/covers/${cover.key}", cover.coverUrl)
        val request = ManualBookRequest(
            title = "T",
            subtitle = "S",
            authors = listOf("A", "Б"),
            publisher = "P",
            publishDate = "2015-03",
            pageCount = 9,
            language = "en",
            heightMm = 1,
            widthMm = 2,
            thicknessMm = 3,
            coverKey = cover.key,
            isbn13 = dune,
        )
        val manual = same { books.createManual(request) }
        assertEquals(cover, manual.cover)
        sameError(409, ApiErrorCode.COVER_NOT_FOUND) { books.updateManual(manual.id, request.copy(coverKey = "no")) }
        same { books.updateManual(manual.id, ManualBookRequest("Only a title")) }
        sameError(404, ApiErrorCode.EDITION_NOT_FOUND) { books.updateManual("no", request) }
        sameError(403, ApiErrorCode.FORBIDDEN) {
            books.updateManual(library.getLibrary().editions.first().id, request)
        }
    }

    @Test
    fun films() = conformance {
        for (kind in listOf(ItemKind.FILM, ItemKind.SERIES, ItemKind.GAME)) same { records.search(kind, "a", limit = 50) }
        same { records.search(ItemKind.FILM, "a & b?", year = 1990) }
        for (id in listOf("film-39", "film-40", "series-3", "series-12", "game-6", "game-58")) same { records.get(id) }
        val cover = same { books.uploadCover(byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), "image/png") }
        val film = ManualRecordRequest("T", "Т", "ru", 1987, cover.key, RecordDetails.Film(listOf("A", "Б"), 90))
        val created = same { records.createManual(film) }
        assertEquals(cover, created.cover)
        same { records.updateManual(created.id, ManualRecordRequest("Only a title", details = RecordDetails.Film())) }
        val series = RecordDetails.Series(listOf("A"), listOf(Season(0, "S", 0, 1990), Season(1)))
        same { records.createManual(ManualRecordRequest("T", details = series)) }
        val editions = listOf(
            GameEdition(GamePlatform.PC, GameCase.BIG_BOX), GameEdition(GamePlatform.OTHER, GameCase.OTHER, OwnPlatform("Amiga", "AMI")),
        )
        val parts = listOf(GamePart("P", GamePartKind.DLC), GamePart("E", GamePartKind.EXPANSION))
        val game = RecordDetails.Game(listOf("D"), listOf("P"), editions, parts)
        same { records.createManual(ManualRecordRequest("T", details = game)) }
        same { records.ownPlatforms() }
        val taken = RecordDetails.Game(editions = listOf(GameEdition(GamePlatform.OTHER, GameCase.OTHER, OwnPlatform("Amstrad", "AMI"))))
        sameError(409, ApiErrorCode.PLATFORM_CODE_USED) { records.createManual(ManualRecordRequest("T", details = taken)) }
        sameError(409, ApiErrorCode.COVER_NOT_FOUND) { records.updateManual(created.id, film.copy(coverKey = "no")) }
        sameError(403, ApiErrorCode.FORBIDDEN) { records.updateManual("film-1", film) }
        sameError(404, ApiErrorCode.NOT_FOUND) { records.updateManual("no", film) }
        sameError(404, ApiErrorCode.NOT_FOUND) { records.get("no") }
    }

    // The in-memory gateway uses up an ID for a wrong value, so these calls are in their own test.
    @Test
    fun wrongValues() = conformance {
        suspend fun wrong(call: suspend GatewayApi.() -> Any?) = sameError(400, ApiErrorCode.BAD_REQUEST, call)

        wrong { auth.updateProfile(" ") }
        wrong { auth.changePassword(ChangePasswordRequest("", "short")) }
        wrong { auth.register(RegisterRequest("X", "0123456789", "X")) }
        wrong { library.addItem("no", ItemTarget(ItemPlace.Cart, -1)) }
        wrong { library.moveItem("no", ItemTarget(ItemPlace.Cart, -1)) }
        wrong { library.addRead("no", ReadRequest("2015-02-30")) }
        wrong { library.updateRead("no", UpdateReadRequest(ReadRequest("2015", ratingQuarters = 0), ReadRequest())) }
        wrong { library.createShelf("", 0) }
        wrong { library.renameShelf("no", "a\nb") }
        wrong { library.moveShelf("no", -1) }
        wrong { library.createCustomStatus(CustomStatusRequest("a", "red")) }
        wrong { library.updateCustomStatus("no", CustomStatusRequest("", "#112233")) }
        wrong { books.search(" ") }
        wrong { books.search("a", limit = 51) }
        wrong { books.importBook(ImportBookRequest(BookSource.MANUAL, "a")) }
        wrong { books.createManual(ManualBookRequest("")) }
        wrong { books.updateManual("no", ManualBookRequest("T", isbn13 = "1")) }
        wrong { records.search(ItemKind.BOOK, "a") }
        wrong { records.search(ItemKind.FILM, "a", year = 1) }
        wrong { records.createManual(ManualRecordRequest("", details = RecordDetails.Film())) }
        wrong { records.updateManual("film-1", ManualRecordRequest("T", year = 1, details = RecordDetails.Film())) }
        sameError(400, ApiErrorCode.INVALID_ISBN) { books.lookup("123") }
        sameError(400, ApiErrorCode.INVALID_COVER) { books.uploadCover(byteArrayOf(1), "image/png") }
        for (type in listOf("image/gif", "", "?")) {
            sameError(415, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE) { books.uploadCover(byteArrayOf(1), type) }
        }
        sameError(413, ApiErrorCode.PAYLOAD_TOO_LARGE) { books.uploadCover(ByteArray(2 * 1024 * 1024 + 1), "image/png") }
    }

    @Test
    fun everyCallNeedsSession() = conformance {
        same { auth.logout() }
        val target = ItemTarget(ItemPlace.Cart, 0)
        val calls = listOf<suspend GatewayApi.() -> Any?>(
            { auth.me() },
            { auth.updateProfile("") },
            { auth.changePassword(ChangePasswordRequest("", "")) },
            { auth.createInvite() },
            { auth.removePasswordLetter() },
            { auth.openedLetters() },
            { auth.changeOpenedLetters(ChangeOpenedLettersRequest(listOf("a b"))) },
            { accounts.getAccounts() },
            { accounts.setState("no", AccountState.OFF) },
            { accounts.delete("no") },
            { accounts.createPasswordLink("no") },
            { accounts.cancelPasswordLink("no") },
            { accounts.getInvites() },
            { accounts.cancelInvite("no") },
            { library.getLibrary() },
            { library.addItem("no", target) },
            { library.moveItem("no", target) },
            { library.removeItem("no") },
            { library.setStatus("no", StatusRef.Custom("no")) },
            { library.setFormat("no", null) },
            { library.addRead("no", ReadRequest("")) },
            { library.updateRead("no", UpdateReadRequest(ReadRequest(""), ReadRequest())) },
            { library.crossOutRead("no") },
            { library.restoreLine("no") },
            { library.rubOutLine("no") },
            { library.createShelf("", 0) },
            { library.renameShelf("no", "") },
            { library.moveShelf("no", 0) },
            { library.reorderShelf("no", emptyList()) },
            { library.deleteShelf("no") },
            { library.createCustomStatus(CustomStatusRequest("", "")) },
            { library.updateCustomStatus("no", CustomStatusRequest("", "")) },
            { library.deleteCustomStatus("no", BuiltInStatus.FINISHED) },
            { library.restoreShelfOrder("no") },
            { library.restoreShelf("no", null, emptyList()) },
            { library.deleteOldShelf("no", emptyList()) },
            { library.restoreCustomStatus("no", emptyList()) },
            { library.deleteCutStatus("no", emptyList()) },
            { books.lookup("") },
            { books.search("") },
            { books.importBook(ImportBookRequest(BookSource.MANUAL, "")) },
            { books.createManual(ManualBookRequest("")) },
            { books.updateManual("no", ManualBookRequest("")) },
            { books.uploadCover(byteArrayOf(), "image/png") },
            { records.search(ItemKind.BOOK, "") },
            { records.get("no") },
            { records.createManual(ManualRecordRequest("", details = RecordDetails.Film())) },
            { records.updateManual("no", ManualRecordRequest("", details = RecordDetails.Film())) },
            { records.ownPlatforms() },
        )
        for (call in calls) sameError(401, ApiErrorCode.UNAUTHENTICATED, call)
    }
}
