package io.github.mr3zee.artlibrary.client.suite

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.CoverCrops
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.FinishOpinionRequest
import io.github.mr3zee.artlibrary.api.library.FrontCrop
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemPose
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.SeasonProgress
import io.github.mr3zee.artlibrary.api.library.SetCopiesRequest
import io.github.mr3zee.artlibrary.api.library.SetCoverCropsRequest
import io.github.mr3zee.artlibrary.api.library.SetEpisodesRequest
import io.github.mr3zee.artlibrary.api.library.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
import io.github.mr3zee.artlibrary.api.library.copies
import io.github.mr3zee.artlibrary.api.library.shownMinutes
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.library.BookSlot
import io.github.mr3zee.artlibrary.client.library.BookcaseShape
import io.github.mr3zee.artlibrary.client.library.BookcaseViewModel
import io.github.mr3zee.artlibrary.client.library.ItemPosition
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.ValueName
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.builtInStatusesOf
import io.github.mr3zee.artlibrary.domain.wingOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.fail
import kotlin.time.Duration.Companion.milliseconds

/** The card of a film, a series, and a game: showings, plays, seasons, episodes, hours, copies, and the position of the item. */
abstract class CardApiSuite : GatewaySuite() {
    protected abstract fun newGateway(wings: Set<Wing>): GatewayApi

    private val pc = GameCopy(GameEdition(GamePlatform.PC, GameCase.DIGITAL), GameStore.GOG)
    private val console = GameCopy(GameEdition(GamePlatform.SWITCH, GameCase.CARD_CASE))
    private fun games(edition: GameCopy?, vararg others: GameCopy) = Copies(edition, others.map(Holding::Game))
    private fun videos(vararg media: VideoMedium) = Copies(holdings = media.map(Holding::Video))

    /** One item of each kind on a shelf. */
    private class Room(val gateway: GatewayApi, val ids: Map<ItemKind, String>) {
        fun calls(kind: ItemKind): LibraryApi = gateway.library(wingOf(kind))
        fun id(kind: ItemKind): String = ids.getValue(kind)
        suspend fun item(kind: ItemKind): LibraryItem = calls(kind).getLibrary().items.single { it.id == id(kind) }
        suspend fun shelf(kind: ItemKind) = ItemPlace.OnShelf(calls(kind).getLibrary().shelves.first().id)
        suspend fun toCart(kind: ItemKind) = calls(kind).moveItem(id(kind), ItemTarget(ItemPlace.Cart, 0))
        suspend fun back(kind: ItemKind) = calls(kind).moveItem(id(kind), ItemTarget(shelf(kind), 0))
    }

    private fun test(block: suspend Room.() -> Unit) = run {
        val gateway = newGateway(Wing.entries.toSet())
        gateway.auth.register(RegisterRequest("ann", "correct horse", "Ann"))
        for (wing in Wing.entries) gateway.wings.openWing(wing)
        val ids = ItemKind.entries.associateWith { kind ->
            val library = gateway.library(wingOf(kind))
            library.addItem(gateway.newRecord(kind), ItemTarget(ItemPlace.OnShelf(library.getLibrary().shelves.first().id), 0)).itemId
        }
        Room(gateway, ids).block()
    }

    private suspend fun GatewayApi.newRecord(kind: ItemKind): String = when (kind) {
        ItemKind.BOOK -> books.createManual(ManualBookRequest("B")).id
        ItemKind.FILM -> records.createManual(ManualRecordRequest("F", details = RecordDetails.Film())).id
        ItemKind.SERIES -> records.createManual(ManualRecordRequest("S", details = RecordDetails.Series())).id
        ItemKind.GAME -> records.createManual(ManualRecordRequest("G", details = RecordDetails.Game())).id
    }

    private suspend fun wrongKind(kind: ItemKind, call: suspend () -> Any?) =
        assertError(409, ApiErrorCode.ITEM_NOT_IN_LIBRARY, ApiErrorReason.WRONG_KIND, ApiErrorValues(itemKind = kind)) { val _ = call() }

    private suspend fun inCrate(call: suspend () -> Any?) =
        assertError(409, ApiErrorCode.ITEM_NOT_IN_LIBRARY, ApiErrorReason.ITEM_IN_CRATE) { val _ = call() }

    private suspend fun onCart(call: suspend () -> Any?) = assertError(409, ApiErrorCode.ITEM_NOT_IN_LIBRARY) { val _ = call() }
    private suspend fun changed(call: suspend () -> Any?) = assertError(409, ApiErrorCode.ITEM_CHANGED) { val _ = call() }
    private suspend fun badRequest(call: suspend () -> Any?) = assertError(400, ApiErrorCode.BAD_REQUEST) { val _ = call() }

    @Test
    fun aLineHasTheFactsOfItsKind() = test {
        val facts = mapOf(
            ReadRequest("2020", venue = Venue.CINEMA) to setOf(ItemKind.FILM, ItemKind.SERIES),
            ReadRequest(extent = PlayExtent.STORY) to setOf(ItemKind.GAME),
            ReadRequest(minutes = 90) to setOf(ItemKind.GAME),
        )
        for (kind in ItemKind.entries) for ((request, kinds) in facts) {
            if (kind !in kinds) {
                wrongKind(kind) { calls(kind).addRead(id(kind), request) }
                continue
            }
            val added = calls(kind).addRead(id(kind), request)
            val read = item(kind).reads.single { it.id == added.readId }
            assertEquals(listOf(request.date, request.venue, request.extent, request.minutes), listOf(read.date, read.venue, read.extent, read.minutes))
            assertEquals(item(kind), added.change.items.single())
        }
        val read = item(ItemKind.FILM).reads.single()
        wrongKind(ItemKind.FILM) { calls(ItemKind.FILM).updateRead(read.id, UpdateReadRequest(ReadRequest(minutes = 1), ReadRequest())) }
        calls(ItemKind.FILM).updateRead(read.id, UpdateReadRequest(ReadRequest("2021", venue = Venue.HOME), ReadRequest("2020", venue = Venue.CINEMA)))
        assertEquals(listOf(read.copy(date = "2021", venue = Venue.HOME)), item(ItemKind.FILM).reads)
        assertEquals(emptyList(), item(ItemKind.FILM).crossedOut)
        badRequest { calls(ItemKind.GAME).addRead(id(ItemKind.GAME), ReadRequest(minutes = -1)) }
    }

    @Test
    fun aSeasonHasItsOwnCard() = test {
        val kind = ItemKind.SERIES
        val (series, api) = id(kind) to calls(kind)
        api.setOpinion(series, OpinionRequest(20, "The series"))
        api.addRead(series, ReadRequest("2020", 36, "Good", venue = Venue.HOME), season = 1)
        api.setOpinion(series, OpinionRequest(30, "Not finished"), season = 2)
        api.setPrivateNotes(series, PrivateNotesRequest("Mine"), season = 2)
        api.setEpisodesSeen(series, 2, SetEpisodesRequest(3, shown = 0))
        api.setEpisodesSeen(series, 0, SetEpisodesRequest(1, shown = 0))
        val item = item(kind)
        assertEquals(listOf<Int?>(1), item.reads.map { it.season })
        assertNull(item.latestRead)
        assertEquals(StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED), item.status)
        assertEquals(Opinion(20, "The series") to null, item.opinion to item.privateNotes)
        assertEquals(listOf(SeasonProgress(0, 1), SeasonProgress(2, 3, Opinion(30, "Not finished"), "Mine")), item.seasons)

        for (other in ItemKind.entries - kind) {
            wrongKind(other) { calls(other).addRead(id(other), ReadRequest(), season = 1) }
            wrongKind(other) { calls(other).setOpinion(id(other), OpinionRequest(20), season = 1) }
            wrongKind(other) { calls(other).setPrivateNotes(id(other), PrivateNotesRequest("Mine"), season = 1) }
            wrongKind(other) { calls(other).setEpisodesSeen(id(other), 1, SetEpisodesRequest(1, 0)) }
        }
        for (season in listOf(-1, 10_000)) badRequest { api.addRead(series, ReadRequest(), season) }
        for (episodes in listOf(-1, 10_001)) badRequest { api.setEpisodesSeen(series, 1, SetEpisodesRequest(episodes, 0)) }
    }

    /** The rating and the review go into the new line, so a crossed-out line would say the same again. */
    @Test
    fun aFinishedOpinionBecomesALineAndLeavesNoCrossedOutLine() = test {
        for ((kind, season) in listOf(ItemKind.BOOK to null, ItemKind.FILM to null, ItemKind.SERIES to null, ItemKind.SERIES to 0, ItemKind.GAME to null)) {
            val (item, api) = id(kind) to calls(kind)
            val before = item(kind)
            suspend fun lines() = item(kind).crossedOut.filter { it.season == season }.map { it.text }
            api.setOpinion(item, OpinionRequest(30, "Not finished"), season)
            val added = api.finishOpinion(item, FinishOpinionRequest(ReadRequest("2024", 30, "Not finished"), shown = Opinion(30, "Not finished")), season)
            val after = item(kind)
            val read = after.reads.single { it.id == added.readId }
            assertEquals(listOf("2024", 30, "Not finished", season), listOf(read.date, read.ratingQuarters, read.review, read.season))
            assertEquals(before.opinion to emptyList(), after.opinion to after.seasons)
            assertEquals(emptyList(), lines())
            assertEquals(if (season == null) StatusRef.BuiltIn(BuiltInStatus.FINISHED) else before.status, after.status)
            assertEquals(after, added.change.items.single())

            // Another device wrote this opinion, and the user never saw it.
            api.setOpinion(item, OpinionRequest(8, "Another device"), season)
            api.finishOpinion(item, FinishOpinionRequest(ReadRequest("2025"), shown = null), season)
            assertEquals(listOf<String?>("Another device"), lines())
            assertEquals(2, item(kind).reads.count { it.season == season })
        }
        wrongKind(ItemKind.FILM) { calls(ItemKind.FILM).finishOpinion(id(ItemKind.FILM), FinishOpinionRequest(ReadRequest()), season = 1) }
        wrongKind(ItemKind.FILM) { calls(ItemKind.FILM).finishOpinion(id(ItemKind.FILM), FinishOpinionRequest(ReadRequest(minutes = 1))) }
    }

    @Test
    fun aCrossedOutLineOfASeasonComesBackWithAllItsFacts() = test {
        val kind = ItemKind.SERIES
        val (series, api) = id(kind) to calls(kind)
        val read = api.addRead(series, ReadRequest("2020", 36, "Good", venue = Venue.CINEMA), season = 3).readId
        api.addRead(series, ReadRequest("2021"), season = 3)
        api.addRead(series, ReadRequest("2022"))
        api.setOpinion(series, OpinionRequest(30, "Old"), season = 3)
        api.setPrivateNotes(series, PrivateNotesRequest("Mine"), season = 3)
        val before = item(kind)
        api.crossOutRead(read)
        api.setOpinion(series, OpinionRequest(shown = Opinion(30, "Old")), season = 3)
        api.setPrivateNotes(series, PrivateNotesRequest(null, shown = "Mine"), season = 3)
        val lines = item(kind).crossedOut
        assertEquals(listOf(CrossedOutKind.READ, CrossedOutKind.NOTES, CrossedOutKind.OPINION), lines.map { it.kind })
        assertEquals(List(3) { 3 as Int? }, lines.map { it.season })
        // Only the lines of the same season are on this card.
        assertEquals(1 to Venue.CINEMA, lines.first().let { it.readsAbove to it.venue })
        for (line in lines) api.restoreLine(line.id)
        val after = item(kind)
        assertEquals(before.reads.map { it.copy(id = "") }, after.reads.map { it.copy(id = "") })
        assertEquals(before.seasons to emptyList(), after.seasons to after.crossedOut)
    }

    @Test
    fun episodesHoursAndCopiesChangeOnlyFromTheValueThatTheUserSaw() = test {
        val (videos, games) = calls(ItemKind.SERIES) to calls(ItemKind.GAME)
        val (series, game) = id(ItemKind.SERIES) to id(ItemKind.GAME)
        videos.setEpisodesSeen(series, 1, SetEpisodesRequest(5, shown = 0))
        changed { videos.setEpisodesSeen(series, 1, SetEpisodesRequest(3, shown = 2)) }
        videos.setEpisodesSeen(series, 1, SetEpisodesRequest(5, shown = 4))
        videos.setEpisodesSeen(series, 1, SetEpisodesRequest(0, shown = 5))
        assertEquals(emptyList(), item(ItemKind.SERIES).seasons)

        games.addRead(game, ReadRequest(minutes = 60))
        games.addRead(game, ReadRequest(minutes = 30))
        assertEquals(90L, item(ItemKind.GAME).shownMinutes)
        games.setTotalMinutes(game, SetTotalMinutesRequest(500))
        changed { games.setTotalMinutes(game, SetTotalMinutesRequest(400, shown = null)) }
        assertEquals(500L, item(ItemKind.GAME).shownMinutes)
        games.setTotalMinutes(game, SetTotalMinutesRequest(null, shown = 500))
        assertEquals(90L, item(ItemKind.GAME).shownMinutes)
        badRequest { games.setTotalMinutes(game, SetTotalMinutesRequest(6_000_001)) }
        wrongKind(ItemKind.SERIES) { videos.setTotalMinutes(series, SetTotalMinutesRequest(1)) }

        games.setCopies(game, SetCopiesRequest(games(console, pc), shown = games(null)))
        changed { games.setCopies(game, SetCopiesRequest(games(null), shown = games(console))) }
        games.setCopies(game, SetCopiesRequest(games(pc, console), shown = games(console, pc)))
        assertEquals(games(pc, console), item(ItemKind.GAME).copies)
    }

    @Test
    fun theCopiesSuitTheItem() = test {
        val media = videos(VideoMedium.UHD_BLU_RAY, VideoMedium.VHS)
        for (kind in listOf(ItemKind.FILM, ItemKind.SERIES)) {
            calls(kind).setCopies(id(kind), SetCopiesRequest(media, videos()))
            assertEquals(media, item(kind).copies)
            wrongKind(kind) { calls(kind).setCopies(id(kind), SetCopiesRequest(games(pc), media)) }
        }
        for (kind in listOf(ItemKind.BOOK, ItemKind.GAME)) wrongKind(kind) { calls(kind).setCopies(id(kind), SetCopiesRequest(media, videos())) }
        val games = calls(ItemKind.GAME)
        for (wrong in listOf(games(pc, pc), games(console.copy(store = GameStore.GOG)))) {
            badRequest { games.setCopies(id(ItemKind.GAME), SetCopiesRequest(wrong, videos())) }
        }
        fun own(name: String, code: String) = GameCopy(GameEdition(GamePlatform.OTHER, GameCase.BIG_BOX, OwnPlatform(name, code)))
        games.setCopies(id(ItemKind.GAME), SetCopiesRequest(games(own(" Amiga ", "ami")), videos()))
        assertEquals(games(own("Amiga", "AMI")), item(ItemKind.GAME).copies)

        val cart = ItemTarget(ItemPlace.Cart, 0)
        val added = games.addItem(gateway.newRecord(ItemKind.GAME), cart, console)
        assertEquals(console, added.change.items.single().edition)
        badRequest { calls(ItemKind.FILM).addItem(gateway.newRecord(ItemKind.FILM), cart, console) }
        badRequest { calls(ItemKind.BOOK).addItem(gateway.newRecord(ItemKind.BOOK), cart, console) }
    }

    @Test
    fun eachKindHasItsOwnStatuses() = test {
        for (kind in ItemKind.entries) for (status in BuiltInStatus.entries) {
            if (status in builtInStatusesOf(kind)) calls(kind).setStatus(id(kind), StatusRef.BuiltIn(status))
            else wrongKind(kind) { calls(kind).setStatus(id(kind), StatusRef.BuiltIn(status)) }
        }
        // A new line of the complete work keeps these two.
        for (kind in listOf(ItemKind.SERIES, ItemKind.GAME)) {
            val special = StatusRef.BuiltIn(builtInStatusesOf(kind).last())
            calls(kind).setStatus(id(kind), special)
            calls(kind).addRead(id(kind), ReadRequest())
            assertEquals(special, item(kind).status)
        }
        val own = calls(ItemKind.FILM).createCustomStatus(CustomStatusRequest("Lent", "#aabbcc")).statusId
        assertError(409, ApiErrorCode.CONFLICT, ApiErrorReason.STATUS_NOT_IN_WING) { calls(ItemKind.FILM).deleteCustomStatus(own, BuiltInStatus.WAITING) }
        calls(ItemKind.FILM).deleteCustomStatus(own, BuiltInStatus.DROPPED)
    }

    @Test
    fun anItemKeepsItsPosition() = test {
        for (kind in ItemKind.entries) {
            val (item, api) = id(kind) to calls(kind)
            val shelf = shelf(kind)
            assertEquals(true, api.moveItem(item, ItemTarget(shelf, 0, ItemPose.FaceOut)).items.single().faceOut)
            toCart(kind)
            back(kind)
            api.putInCrate(item, emptyList())
            back(kind)
            assertEquals(true, item(kind).faceOut)
            api.moveItem(item, ItemTarget(shelf, 0, ItemPose.Standing))
            assertEquals(false, item(kind).faceOut)
            badRequest { api.moveItem(item, ItemTarget(ItemPlace.Cart, 0, ItemPose.FaceOut)) }
        }
    }

    @Test
    fun itemsLieInStacks() = test {
        val kind = ItemKind.GAME
        val (first, api, shelf) = Triple(id(kind), calls(kind), shelf(kind))
        suspend fun poses() = api.getLibrary().run { shelves.first().itemIds.map { id -> items.single { it.id == id }.let { it.stackId to it.faceOut } } }
        suspend fun shelfChanged(pose: ItemPose, index: Int = 1) =
            assertError(409, ApiErrorCode.SHELF_CHANGED) { api.moveItem(first, ItemTarget(shelf, index, pose)) }

        shelfChanged(ItemPose.StackOf("nobody"))
        val second = api.addItem(gateway.newRecord(kind), ItemTarget(shelf, 1, ItemPose.NewStack)).itemId
        val stack = checkNotNull(poses().last().first)
        assertEquals(listOf(null to false, stack to false), poses())
        api.moveItem(first, ItemTarget(shelf, 0, ItemPose.StackOf(second)))
        assertEquals(listOf<Pair<String?, Boolean>>(stack to false, stack to false), poses())
        // An item that turns its front to the reader leaves the stack, and nothing can lie on it.
        api.moveItem(second, ItemTarget(shelf, 1, ItemPose.FaceOut))
        assertEquals(listOf(stack to false, null to true), poses())
        shelfChanged(ItemPose.StackOf(second), index = 0)
        // A stack beside another one is a stack of its own.
        api.moveItem(second, ItemTarget(shelf, 1, ItemPose.NewStack))
        assertEquals(2, poses().mapNotNull { it.first }.toSet().size)
        assertError(409, ApiErrorCode.SHELF_CHANGED) {
            api.addItem(gateway.newRecord(kind), ItemTarget(shelf, 2, ItemPose.StackOf(first)))
        }
    }

    /** The way of the room: its view model turns the item, and the view model of the next visit shows it as it was. */
    @Test
    fun aTurnInTheRoomComesBackAfterAReload() = test {
        for (kind in listOf(ItemKind.BOOK, ItemKind.FILM)) {
            for (position in listOf(ItemPosition.LYING, ItemPosition.FACE_OUT, ItemPosition.STANDING)) {
                val turned = visit(kind) { model ->
                    model.turn(id(kind))
                    waitUntil { item(kind).run { (stackId != null) == (position == ItemPosition.LYING) && faceOut == (position == ItemPosition.FACE_OUT) } }
                    slot(kind, model)
                }
                assertEquals(position, turned.position)
                assertEquals(turned, visit(kind) { slot(kind, it) })
            }
        }
    }

    /** The server saves the turn as one move, and each device computes the same boards from it (P-184). */
    @Test
    fun aTurnOnAFullBoardPushesTheSameItemsOnEachDevice() = test {
        for (kind in listOf(ItemKind.BOOK, ItemKind.FILM)) {
            val api = calls(kind)
            val place = shelf(kind)
            repeat(3) { api.addItem(gateway.newRecord(kind), ItemTarget(place, 0)) }
            fun rowOf(model: BookcaseViewModel) = checkNotNull(model.state.value.row(place)).books.map { it.slot }
            val end = visit(kind) { model -> rowOf(model).last().let { it.offsetMm + it.widthMm } }
            val shape = BookcaseShape(boardMm = end + 1)
            val turned = visit(kind, shape) { model ->
                val first = rowOf(model).first().itemId
                assertEquals(setOf(0), rowOf(model).map { it.board }.toSet())
                model.turn(first)
                waitUntil { api.getLibrary().items.single { it.id == first }.stackId != null }
                rowOf(model)
            }
            assertEquals(listOf(0, 1), listOf(turned.first().board, turned.last().board))
            assertEquals(turned, visit(kind, shape) { rowOf(it) })
        }
    }

    private suspend fun <T> Room.visit(kind: ItemKind, shape: BookcaseShape = BookcaseShape(), block: suspend (BookcaseViewModel) -> T): T =
        BookcaseViewModel(LibraryStore(calls(kind)), Dispatchers.Unconfined, shape).use { model ->
            model.subscribe {}
            model.state.first { it.loading == Loading.Done }
            block(model)
        }

    private fun Room.slot(kind: ItemKind, model: BookcaseViewModel): BookSlot =
        model.state.value.shelves.flatMap { it.books }.single { it.face.itemId == id(kind) }.slot

    private suspend fun waitUntil(isTrue: suspend () -> Boolean) {
        repeat(250) {
            if (isTrue()) return
            delay(20.milliseconds)
        }
        fail("The change wasn't saved.")
    }

    @Test
    fun eachPositionHasItsPartOfTheCover() = test {
        val (film, api) = id(ItemKind.FILM) to calls(ItemKind.FILM)
        val crops = CoverCrops("a", CoverCrop(0, 2_500, 7_500), CoverCrop(10_000, 0, 1), CoverCrop(1, 2, 3_333))
        api.setCoverCrops(film, SetCoverCropsRequest(crops))
        assertEquals(crops, item(ItemKind.FILM).coverCrops)
        for (wrong in listOf(CoverCrops("a", CoverCrop(0, 1, 10_000)), CoverCrops("a"), CoverCrops("", poster = CoverCrop(0, 0, 1)))) {
            badRequest { api.setCoverCrops(film, SetCoverCropsRequest(wrong)) }
        }
        api.setCoverCrops(film, SetCoverCropsRequest(CoverCrops("b", lying = CoverCrop(4, 5, 6))))
        assertEquals(CoverCrops("b", lying = CoverCrop(4, 5, 6)), item(ItemKind.FILM).coverCrops)
        api.setCoverCrops(film, SetCoverCropsRequest(null))
        assertEquals(null, item(ItemKind.FILM).coverCrops)
    }

    @Test
    fun onlyAFilmAndASeriesHaveAPartForTheLid() = test {
        val poster = SetCoverCropsRequest(CoverCrops("a", poster = CoverCrop(0, 0, 5_000)))
        for (kind in listOf(ItemKind.FILM, ItemKind.SERIES)) calls(kind).setCoverCrops(id(kind), poster)
        wrongKind(ItemKind.GAME) { calls(ItemKind.GAME).setCoverCrops(id(ItemKind.GAME), poster) }
    }

    @Test
    fun onlyASeriesHasAPartForTheFrontOfItsCase() = test {
        val parts = CoverCrops("a", poster = CoverCrop(0, 0, 5_000), front = FrontCrop(0, 10_000, 3_333))
        calls(ItemKind.SERIES).setCoverCrops(id(ItemKind.SERIES), SetCoverCropsRequest(parts))
        assertEquals(parts, item(ItemKind.SERIES).coverCrops)
        for (kind in listOf(ItemKind.FILM, ItemKind.GAME)) wrongKind(kind) {
            calls(kind).setCoverCrops(id(kind), SetCoverCropsRequest(CoverCrops("a", front = FrontCrop(0, 0, 5_000))))
        }
    }

    /** P-260. */
    @Test
    fun aChosenPartHasAtLeastAThirdOfThePicture() = test {
        val (series, api) = id(ItemKind.SERIES) to calls(ItemKind.SERIES)
        for (small in listOf(CoverCrops("a", poster = CoverCrop(0, 0, 3_332)), CoverCrops("a", front = FrontCrop(0, 0, 3_332)))) {
            assertError(400, ApiErrorCode.BAD_REQUEST, ApiErrorReason.OUT_OF_RANGE, ApiErrorValues(ValueName.CROP_SIZE, 3_333, 10_000)) {
                api.setCoverCrops(series, SetCoverCropsRequest(small))
            }
        }
    }

    @Test
    fun whatTheUserDidKeepsAnItemOffTheCart() = test {
        suspend fun refused(kind: ItemKind, reason: ApiErrorReason) =
            assertError(409, ApiErrorCode.ITEM_HAS_READS, reason, ApiErrorValues(itemKind = kind)) { toCart(kind) }
        val (videos, games) = calls(ItemKind.SERIES) to calls(ItemKind.GAME)
        val (series, game) = id(ItemKind.SERIES) to id(ItemKind.GAME)
        val read = videos.addRead(series, ReadRequest(), season = 1).readId
        refused(ItemKind.SERIES, ApiErrorReason.ITEM_HAS_LINES)
        videos.crossOutRead(read)
        videos.setOpinion(series, OpinionRequest(20), season = 1)
        refused(ItemKind.SERIES, ApiErrorReason.ITEM_HAS_LINES)
        videos.setOpinion(series, OpinionRequest(shown = Opinion(20)), season = 1)
        videos.setEpisodesSeen(series, 1, SetEpisodesRequest(1, 0))
        refused(ItemKind.SERIES, ApiErrorReason.ITEM_HAS_EPISODES)
        videos.setEpisodesSeen(series, 1, SetEpisodesRequest(0, 1))
        videos.setPrivateNotes(series, PrivateNotesRequest("Mine"), season = 1)
        videos.setCopies(series, SetCopiesRequest(videos(VideoMedium.DVD), videos()))
        toCart(ItemKind.SERIES)
        assertEquals("Mine" to videos(VideoMedium.DVD), item(ItemKind.SERIES).let { it.seasons.single().privateNotes to it.copies })
        onCart { videos.setEpisodesSeen(series, 1, SetEpisodesRequest(1, 0)) }

        games.setTotalMinutes(game, SetTotalMinutesRequest(0))
        refused(ItemKind.GAME, ApiErrorReason.ITEM_HAS_PLAY_TIME)
        games.setTotalMinutes(game, SetTotalMinutesRequest(null, shown = 0))
        toCart(ItemKind.GAME)
        onCart { games.setTotalMinutes(game, SetTotalMinutesRequest(5)) }
    }

    @Test
    fun anItemInTheCrateDoesNotChange() = test {
        val (series, api) = id(ItemKind.SERIES) to calls(ItemKind.SERIES)
        api.setEpisodesSeen(series, 1, SetEpisodesRequest(2, 0))
        val before = item(ItemKind.SERIES)
        api.putInCrate(series, emptyList())
        inCrate { api.setEpisodesSeen(series, 1, SetEpisodesRequest(3, 2)) }
        inCrate { api.setCopies(series, SetCopiesRequest(videos(VideoMedium.DVD), videos())) }
        inCrate { api.setCoverCrops(series, SetCoverCropsRequest(null)) }
        back(ItemKind.SERIES)
        assertEquals(before, item(ItemKind.SERIES))
    }
}
