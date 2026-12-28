package io.github.mr3zee.artlibrary.client.suite

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.export.ArchiveAccount
import io.github.mr3zee.artlibrary.api.export.ArchiveDeliveryLine
import io.github.mr3zee.artlibrary.api.export.ArchiveItem
import io.github.mr3zee.artlibrary.api.export.ArchiveLineKind
import io.github.mr3zee.artlibrary.api.export.ArchiveLooseRecords
import io.github.mr3zee.artlibrary.api.export.ArchiveManifest
import io.github.mr3zee.artlibrary.api.export.ArchiveRoom
import io.github.mr3zee.artlibrary.api.export.ArchiveRoomSharing
import io.github.mr3zee.artlibrary.api.export.ArchiveSharing
import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlinx.serialization.json.Json

/** The export of the own data. `ArchiveTest` in `shared/api` has the rules of the format. */
abstract class ExportApiSuite : GatewaySuite() {
    /** An image that the gateway accepts. */
    protected abstract val png: ByteArray

    /** The files of a ZIP file by their names, in their order. */
    protected abstract fun unzip(file: ByteArray): Map<String, ByteArray>

    private val password = "correct horse"

    private suspend fun GatewayApi.register(name: String) = auth.register(RegisterRequest(name, password, "The $name"))

    private suspend fun GatewayApi.download(privateNotes: Boolean = true): Map<String, ByteArray> {
        val parts = mutableListOf<ByteArray>()
        val name = export.export(ExportRequest(privateNotes)) { parts += it }
        assertTrue(Regex("art-library-\\d{4}-\\d\\d-\\d\\d\\.zip").matches(name), name)
        return unzip(parts.fold(ByteArray(0), ByteArray::plus))
    }

    private inline fun <reified T> Map<String, ByteArray>.json(name: String): T = Json.decodeFromString(getValue(name).decodeToString())

    private fun Map<String, ByteArray>.texts(): Map<String, String> = filterKeys { !it.startsWith("covers/") }.mapValues { it.value.decodeToString() }

    /** The random IDs in the order of their first place, and the times, are different in each account. */
    private fun Map<String, ByteArray>.withoutIds(): Map<String, String> {
        val numbers = mutableMapOf<String, String>()
        val id = Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|\\b(item|shelf|edition|record|stack|status|account)-\\d+")
        return texts().mapValues { (_, text) ->
            text.replace(id) { numbers.getOrPut(it.value) { "ID ${numbers.size}" } }.replace(Regex("\\d{4}-\\d\\d-\\d\\dT[0-9:.]+Z"), "TIME")
        }
    }

    @Test
    fun hasEverythingOfTheOwner() = run {
        val gateway = newGateway()
        gateway.register("ann")
        gateway.fillAccount(png)
        val files = gateway.download()

        assertEquals("manifest.json", files.keys.last())
        val manifest = files.json<ArchiveManifest>("manifest.json")
        assertTrue(manifest.software.isNotEmpty() && manifest.options.privateNotes)
        assertEquals(listOf(Wing.GAMES to 2, Wing.BOOKS to 9, Wing.VIDEO to 2), manifest.rooms.map { it.wing to it.items })
        val account = ArchiveAccount(
            "ann", "The ann", ArchiveSharing(ratings = true, dates = false, reviews = true, wishlist = false, progress = true),
            listOf(ArchiveRoomSharing(Wing.GAMES, true), ArchiveRoomSharing(Wing.BOOKS, true), ArchiveRoomSharing(Wing.VIDEO, false)),
        )
        assertEquals(account, files.json("account.json"))
        checkBooks(files.json("rooms/books.json"), files)
        checkVideo(files.json("rooms/video.json"))
        checkGames(files.json("rooms/games.json"))
        assertEquals(setOf("Loose book", "Loose film"), files.json<ArchiveLooseRecords>("records-without-item.json").records.map { it.title }.toSet())
        assertEquals(
            setOf("books.csv", "films.csv", "series.csv", "games.csv", "seasons.csv", "history.csv"),
            files.keys.filter { it.startsWith("csv/") }.map { it.removePrefix("csv/") }.toSet(),
        )
    }

    private fun ArchiveRoom.item(title: String): ArchiveItem = items.single { item -> item.record == records.single { it.title == title }.id }

    private fun checkBooks(room: ArchiveRoom, files: Map<String, ByteArray>) {
        val book = room.item("Typed, by \"hand\"")
        val below = room.item("Below")
        assertEquals("Lent to a friend" to "#abcdef", room.ownStatuses.single { it.id == book.ownStatus }.let { it.name to it.color })
        assertEquals("=SUM(1), a \"good\"\nbook" to 33, book.history.single().let { it.review to it.ratingQuarters })
        assertEquals("An old review" to ArchiveLineKind.HISTORY, book.crossedOut.single().let { it.text to it.kind })
        assertTrue(book.hiddenFromFriends && book.faceOut)
        val crops = assertNotNull(book.coverCrops)
        assertEquals(listOf(1001, 1004), listOf(crops.standing?.left, crops.lying?.left))
        assertEquals("secret of the book", book.privateNotes)
        assertEquals(setOf("An old opinion", "secret that is crossed out"), below.crossedOut.map { it.text }.toSet())
        assertEquals("Not for me", below.notFinished?.review)
        assertEquals(below.stack, assertNotNull(room.item("Above").stack))
        assertEquals(listOf("Novels", "Tidy"), room.shelves.map { it.name })
        assertEquals(listOf("Second", "First").map { room.item(it).id }, room.shelves.last().handOrder)
        assertEquals("Old novels" to listOf(room.item("From the old shelf").id), room.oldShelves.single().let { it.name to it.items })
        assertEquals("Cut status" to listOf(below.id), room.cutStatuses.single().let { it.name to it.items })
        assertEquals(BuiltInStatus.POSTPONED, below.status)
        assertEquals(listOf(room.item("Wanted").id), room.wishlist)
        assertEquals(listOf(room.item("In the crate").id to false, room.item("A wish in the crate").id to true), room.crate.map { it.item to it.fromWishlist })

        val waiting = room.records.single { it.title == "Waiting" }.id
        assertEquals(
            listOf(ArchiveDeliveryLine("9780306406157", DeliveryLineState.FOUND, ItemKind.BOOK, waiting), ArchiveDeliveryLine("9780140328000", DeliveryLineState.NOT_FOUND)),
            room.deliveries.single().lines,
        )

        val record = room.records.single { it.id == book.record }
        assertTrue(record.typedByHand)
        assertEquals(listOf(321, 211, 131, 29), record.book?.run { listOf(pages, heightMm, widthMm, thicknessMm) })
        // The parts say which picture they are for.
        assertEquals(crops.cover, assertNotNull(record.cover).file.removePrefix("covers/").substringBefore('.'))
        val picture = files.getValue(assertNotNull(record.cover).file)
        assertTrue(picture.isNotEmpty())
        assertEquals(1, files.keys.count { it.startsWith("covers/") })
    }

    private fun checkVideo(room: ArchiveRoom) {
        assertEquals(2, room.item("A Film").copies.size)
        assertEquals(1007, room.item("A Film").coverCrops?.poster?.left)
        val series = room.item("A Series")
        assertEquals(1010, series.coverCrops?.front?.middleX)
        assertEquals(listOf(8 to "secret of season 1", 0 to "secret of season 2"), series.seasons.map { it.episodes to it.privateNotes })
        assertEquals(listOf(12, 14), room.records.single { it.title == "A Series" }.series?.seasons?.map { it.episodes })
    }

    private fun checkGames(room: ArchiveRoom) {
        val game = room.item("A Game")
        assertEquals(4321 to 1234, game.totalMinutes to game.history.single().minutes)
        assertEquals("My machine" to "MYM", game.copyOnShelf?.ownPlatform?.let { it.name to it.code })
        assertEquals("The Addition", room.records.first().game?.additions?.single()?.name)
    }

    /** P-147: the option makes the export of an account that never had a private note. */
    @Test
    fun withoutPrivateNotesIsAsIfThereWereNone() = run {
        val gateway = newGateway()
        gateway.register("ann")
        gateway.fillAccount(png)
        val without = gateway.download(privateNotes = false).withoutIds()
        gateway.auth.logout()
        gateway.register("ann2")
        gateway.fillAccount(png, withNotes = false)
        val never = gateway.download(privateNotes = true).withoutIds().mapValues { it.value.replace("ann2", "ann") }
        assertEquals(never.keys, without.keys)
        for (name in never.keys - "manifest.json") assertEquals(never[name], without[name], name)
        assertEquals(never.getValue("manifest.json").replace("\"privateNotes\":true", "\"privateNotes\":false"), without["manifest.json"])
        assertTrue(without.values.none { "secret" in it })
    }

    @Test
    fun accountWithoutARoomHasAnExport() = run {
        val gateway = newGateway()
        gateway.register("ann")
        val files = gateway.download()
        assertEquals(emptyList(), files.json<ArchiveManifest>("manifest.json").rooms)
        assertTrue(files.keys.none { it.startsWith("rooms/") || it.startsWith("covers/") })
    }

    @Test
    fun needsASession() = run {
        val gateway = newGateway()
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { gateway.download() }
        gateway.register("ann")
        gateway.auth.logout()
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { gateway.download() }
    }

    @Test
    fun startsOnlyOnceAMinuteForEachAccount() = run {
        val gateway = newGateway()
        gateway.register("ann")
        gateway.download()
        assertError(429, ApiErrorCode.TOO_MANY_REQUESTS) { gateway.download() }
        clock.advance(59.seconds)
        assertError(429, ApiErrorCode.TOO_MANY_REQUESTS) { gateway.download(privateNotes = false) }
        // A refused export doesn't count, and another account has its own minute.
        gateway.auth.logout()
        gateway.register("bob")
        gateway.download()
        gateway.auth.logout()
        gateway.auth.login(LoginRequest("ann", password))
        clock.advance(1.seconds)
        gateway.download()
    }

    /** Each text of an account has its name. No export has the name of the other one, and each has all its own texts. */
    @Test
    fun hasNothingOfAnotherAccount() = run {
        val gateway = newGateway()
        val accounts = listOf("alphaowner", "bravoowner")
        val entered = accounts.associateWith { mutableSetOf<String>() }
        for (name in accounts) {
            gateway.register(name)
            for (wing in Wing.entries) gateway.wings.openWing(wing)
            gateway.auth.logout()
        }
        // The accounts take turns, so that their rows lie between each other.
        repeat(ROUNDS) { round ->
            // The number of sign-ins in a time has a limit.
            clock.advance(10.minutes)
            for (name in accounts) {
                gateway.auth.login(LoginRequest(name, password))
                gateway.enterSomething(Random(round * 31 + name.hashCode()), name, entered.getValue(name))
                gateway.auth.logout()
            }
        }
        for (name in accounts) {
            gateway.auth.login(LoginRequest(name, password))
            val text = gateway.download().texts().filterKeys { it.endsWith(".json") }.values.joinToString("\n")
            for (other in accounts - name) assertTrue(other !in text, "The export of $name has data of $other.")
            assertEquals(emptyList(), entered.getValue(name).filter { it !in text }, "The export of $name doesn't have everything.")
            gateway.auth.logout()
        }
    }

    private suspend fun GatewayApi.enterSomething(random: Random, name: String, entered: MutableSet<String>) {
        fun text(what: String) = "$name $what ${random.nextInt(1_000_000)}".also { entered += it }
        val wing = Wing.entries.random(random)
        val record = when (wing) {
            Wing.BOOKS -> books.createManual(ManualBookRequest(text("book"))).id
            Wing.VIDEO -> records.createManual(ManualRecordRequest(text("film"), details = RecordDetails.Film(listOf(text("director"))))).id
            Wing.GAMES -> records.createManual(ManualRecordRequest(text("game"), details = RecordDetails.Game())).id
        }
        if (random.nextInt(4) == 0) return
        val api = library(wing)
        val shelf = ItemPlace.OnShelf(if (random.nextInt(3) == 0) api.createShelf(text("s"), 0).shelfId else api.getLibrary().shelves.random(random).id)
        val place = if (random.nextInt(4) == 0) ItemPlace.Cart else shelf
        val item = api.addItem(record, ItemTarget(place, 0)).itemId
        if (random.nextBoolean()) api.setPrivateNotes(item, PrivateNotesRequest(text("notes")))
        if (place is ItemPlace.OnShelf && random.nextBoolean()) {
            val read = api.addRead(item, ReadRequest(review = text("review"))).readId
            if (random.nextBoolean()) api.crossOutRead(read)
        }
        if (random.nextInt(4) == 0) api.putInCrate(item, api.getLibrary().crate.map { it.item.id })
    }

    /** The cover belongs to the one who uploaded it. A record can use a cover of another account, because its key is no secret between users. */
    @Test
    fun hasOnlyTheOwnPictures() = run {
        val gateway = newGateway()
        gateway.register("ann")
        val key = gateway.books.uploadCover(png, "image/png").key
        gateway.auth.logout()
        gateway.registerReader("bob")
        val book = gateway.books.createManual(ManualBookRequest("Mine", coverKey = key)).id
        val shelf = gateway.library(Wing.BOOKS).getLibrary().shelves.single().id
        gateway.library(Wing.BOOKS).addItem(book, ItemTarget(ItemPlace.OnShelf(shelf), 0))
        val files = gateway.download()
        assertTrue(files.keys.none { it.startsWith("covers/") })
        assertNull(files.json<ArchiveRoom>("rooms/books.json").records.single().cover)
    }

    /** P-196: the cover of a friend's book is a picture of the reader who copied it. The friend's own export doesn't change. */
    @Test
    fun hasTheCopiedCoverOfAFriend() = run {
        val gateway = newGateway()
        gateway.registerReader("ann")
        val cover = gateway.books.uploadCover(png, "image/png").key
        val book = gateway.books.createManual(ManualBookRequest("Recipes", coverKey = cover)).id
        val shelf = gateway.library(Wing.BOOKS).getLibrary().shelves.first().id
        gateway.library(Wing.BOOKS).addItem(book, ItemTarget(ItemPlace.OnShelf(shelf), 0))
        gateway.sharing.setSwitches(SharingSwitches.DEFAULT)
        gateway.auth.logout()
        gateway.registerReader("bob")
        gateway.friends.sendRequest("ann")
        gateway.auth.logout()
        gateway.auth.login(LoginRequest("ann", password))
        gateway.friends.acceptLetter(gateway.friends.getFriends().letters.single().id)
        gateway.auth.logout()

        gateway.auth.login(LoginRequest("bob", password))
        val friend = gateway.friends.getFriends().friends.single().id
        val item = assertNotNull(gateway.visits.visit(friend).library).items.single().id
        val copy = gateway.visits.copyCover(friend, item).key
        val record = gateway.books.createManual(ManualBookRequest("Recipes", coverKey = copy)).id
        gateway.library(Wing.BOOKS).addItem(record, ItemTarget(ItemPlace.Cart, 0))
        val files = gateway.download()
        val file = assertNotNull(files.json<ArchiveRoom>("rooms/books.json").records.single().cover).file
        assertEquals(listOf(file), files.keys.filter { it.startsWith("covers/") })
        assertEquals(1, files.json<ArchiveManifest>("manifest.json").covers)
    }

    private companion object {
        const val ROUNDS = 25
    }
}
