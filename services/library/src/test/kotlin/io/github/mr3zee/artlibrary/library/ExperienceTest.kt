package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.domain.Wing as Wings
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.Copies
import io.github.mr3zee.artlibrary.library.v1.CrossedOutKind
import io.github.mr3zee.artlibrary.library.v1.ExperienceContent
import io.github.mr3zee.artlibrary.library.v1.Holding
import io.github.mr3zee.artlibrary.library.v1.Item
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.Place
import io.github.mr3zee.artlibrary.library.v1.PlayExtent
import io.github.mr3zee.artlibrary.library.v1.Venue
import io.github.mr3zee.artlibrary.library.v1.VideoMedium
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import java.sql.SQLException
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import org.junit.jupiter.api.AfterAll

/** What a reader does with films, series, and games: showings, plays, episodes, copies, and the third position. */
class ExperienceTest {
    companion object {
        private const val MAX_LINES = 3
        private val server = TestServer(instanceWings = Wings.entries.toSet(), maxCrossedOutLines = MAX_LINES)
        private val accounts = AtomicInteger()
        private val PC = gameCopy("PC", "DIGITAL", store = "GOG")
        private val SWITCH = gameCopy("SWITCH", "CARD_CASE")

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    /** One wing as a client knows it from the changes. */
    private class Room(val calls: AccountCalls, var client: ClientLibrary) {
        val shelf = shelf(client.shelves.first().id)

        fun LibraryChange.applied(): LibraryChange = also { client = client.with(it) }
        suspend fun change(call: suspend AccountCalls.() -> LibraryChange): LibraryChange = calls.call().applied()
        suspend fun add(kind: ItemKind, place: Place = shelf, index: Int = 0): String =
            calls.addItem(place, index, itemKind = kind).also { it.change.applied() }.itemId

        suspend fun line(item: String, content: ExperienceContent, season: Int? = null): String =
            calls.addRead(item, content, season).also { it.change.applied() }.experienceId

        fun item(id: String): Item = client.items.getValue(id)
        fun status(id: String): BuiltInStatus? = (item(id).status.kind as? io.github.mr3zee.artlibrary.library.v1.ItemStatus.Kind.BuiltIn)?.value
    }

    private lateinit var books: Room
    private lateinit var videos: Room
    private lateinit var games: Room

    /** At the end, the state from the changes is the stored state. So a call that failed changed nothing. */
    private fun test(block: suspend () -> Unit) = runBlocking {
        val account = server.register("experience${accounts.incrementAndGet()}").account.id
        val rooms = listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES).map { wing ->
            val calls = AccountCalls(server.library, account, wing)
            calls.openWing()
            Room(calls, ClientLibrary(calls.get()))
        }
        books = rooms[0]
        videos = rooms[1]
        games = rooms[2]
        block()
        for (room in rooms) assertEquals(ClientLibrary(room.calls.get()), room.client)
    }

    private suspend fun conflict(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.FAILED_PRECONDITION, call)
    private suspend fun invalid(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.INVALID_ARGUMENT, call)
    private suspend fun changedElsewhere(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.ABORTED, call)

    // The facts of a line.

    @Test
    fun aLineHasTheFactsOfItsKind() = test {
        val film = videos.add(ItemKind.FILM)
        val series = videos.add(ItemKind.SERIES)
        val game = games.add(ItemKind.GAME)
        val showing = content("2025-03-01", 33, "Good", venue = Venue.CINEMA)
        val play = content(null, minutes = 2_460, extent = PlayExtent.EVERYTHING)
        videos.line(film, showing)
        videos.line(series, content("2025", venue = Venue.HOME), season = 0)
        games.line(game, play)
        assertEquals(listOf(showing), videos.item(film).experiences.map { it.content })
        assertFalse(videos.item(film).experiences.single().presence.hasSeason)
        assertEquals(0, videos.item(series).experiences.single().season)
        assertTrue(videos.item(series).experiences.single().presence.hasSeason)
        assertEquals(listOf(play), games.item(game).experiences.map { it.content })

        val changed = content("2025-03-02", venue = Venue.ELSEWHERE)
        videos.change { updateRead(item(film).experiences.single().id, changed) }
        assertEquals(changed, videos.item(film).experiences.single().content)
        // The season of a line stays.
        videos.change { updateRead(item(series).experiences.single().id, changed) }
        assertEquals(0, videos.item(series).experiences.single().season)
    }

    private suspend fun AccountCalls.item(id: String): Item = get().items.single { it.id == id }

    @Test
    fun aFactOfAnotherKindIsRejected() = test {
        val book = books.add(ItemKind.BOOK)
        val film = videos.add(ItemKind.FILM)
        val series = videos.add(ItemKind.SERIES)
        val game = games.add(ItemKind.GAME)
        val all = listOf(
            Triple(content(null, venue = Venue.HOME), null, setOf(film, series)),
            Triple(content(null, extent = PlayExtent.STORY), null, setOf(game)),
            Triple(content(null, minutes = 0), null, setOf(game)),
            Triple(content("2020"), 1, setOf(series)),
        )
        for ((room, item) in listOf(books to book, videos to film, videos to series, games to game)) {
            val line = room.line(item, content("2020"))
            for ((values, season, kinds) in all) {
                if (item in kinds) room.line(item, values, season)
                else conflict { room.calls.addRead(item, values, season) }
                if (season == null) {
                    if (item in kinds) room.change { updateRead(line, values) } else conflict { room.calls.updateRead(line, values) }
                }
            }
            if (item != series) {
                conflict { room.calls.setOpinion(item, opinion(8), ofSeason = 1) }
                conflict { room.calls.setPrivateNotes(item, "Mine", ofSeason = 1) }
                conflict { room.calls.setEpisodes(item, 1, 1, 0) }
            }
            if (item != game) conflict { room.calls.setTotalMinutes(item, 1, null) }
        }
    }

    @Test
    fun wrongValuesAreRejected() = test {
        val series = videos.add(ItemKind.SERIES)
        val game = games.add(ItemKind.GAME)
        for (season in listOf(-1, 10_000)) {
            invalid { videos.calls.addRead(series, content("2020"), season) }
            invalid { videos.calls.setOpinion(series, opinion(8), season) }
            invalid { videos.calls.setPrivateNotes(series, "Mine", season) }
            invalid { videos.calls.setEpisodes(series, season, 1, 0) }
        }
        for (episodes in listOf(-1, 10_001)) invalid { videos.calls.setEpisodes(series, 1, episodes, 0) }
        for (minutes in listOf(-1, 6_000_001)) {
            invalid { games.calls.setTotalMinutes(game, minutes, null) }
            invalid { games.calls.addRead(game, content(null, minutes = minutes)) }
        }
        for (rating in listOf(3, 41)) invalid { videos.calls.setOpinion(series, opinion(rating), 1) }
        invalid { videos.calls.addRead(series, content(null, venue = Venue.UNSPECIFIED)) }
        invalid { games.calls.addRead(game, content(null, extent = PlayExtent.UNSPECIFIED)) }
    }

    // The status.

    @Test
    fun onlyALineOfTheCompleteWorkFinishesIt() = test {
        val series = videos.add(ItemKind.SERIES)
        videos.line(series, content("2020"), season = 1)
        assertEquals(BuiltInStatus.NOT_STARTED, videos.status(series))
        videos.line(series, content("2021"))
        assertEquals(BuiltInStatus.FINISHED, videos.status(series))
    }

    @Test
    fun waitingAndNoEndStayAfterALine() = test {
        val series = videos.add(ItemKind.SERIES)
        videos.change { setStatus(series, builtIn(BuiltInStatus.WAITING)) }
        videos.line(series, content("2020"))
        assertEquals(BuiltInStatus.WAITING, videos.status(series))
        val game = games.add(ItemKind.GAME)
        games.change { setStatus(game, builtIn(BuiltInStatus.ENDLESS)) }
        games.line(game, content("2020"))
        assertEquals(BuiltInStatus.ENDLESS, games.status(game))
    }

    @Test
    fun eachKindHasItsOwnStatuses() = test {
        val items = listOf(books, videos, videos, games).zip(listOf(ItemKind.BOOK, ItemKind.FILM, ItemKind.SERIES, ItemKind.GAME))
        for ((room, kind) in items) {
            val item = room.add(kind)
            for ((status, owner) in listOf(BuiltInStatus.WAITING to ItemKind.SERIES, BuiltInStatus.ENDLESS to ItemKind.GAME)) {
                if (kind == owner) room.change { setStatus(item, builtIn(status)) }
                else conflict { room.calls.setStatus(item, builtIn(status)) }
            }
        }
    }

    /** A film can have the own status too, and it never waits for a season. */
    @Test
    fun theReplacementOfAnOwnStatusSuitsEachKindOfTheRoom() = test {
        val inVideos = videos.calls.createStatus("Lent", "#aabbcc").also { with(videos) { it.change.applied() } }.statusId
        conflict { videos.calls.deleteStatus(inVideos, BuiltInStatus.WAITING) }
        conflict { videos.calls.deleteStatus(inVideos, BuiltInStatus.ENDLESS) }
        videos.change { deleteStatus(inVideos, BuiltInStatus.DROPPED) }
        val game = games.add(ItemKind.GAME)
        val inGames = games.calls.createStatus("Lent", "#aabbcc").also { with(games) { it.change.applied() } }.statusId
        games.change { setStatus(game, custom(inGames)) }
        games.change { deleteStatus(inGames, BuiltInStatus.ENDLESS) }
        assertEquals(BuiltInStatus.ENDLESS, games.status(game))
    }

    // Episodes and seasons.

    @Test
    fun episodesArePunchedAndTakenBack() = test {
        val series = videos.add(ItemKind.SERIES)
        videos.change { setEpisodes(series, 1, 1, seen = 0) }
        // A press on a later ring punches all rings up to it.
        videos.change { setEpisodes(series, 1, 5, seen = 1) }
        videos.change { setEpisodes(series, 1, 4, seen = 5) }
        videos.change { setEpisodes(series, 0, 2, seen = 0) }
        assertEquals(listOf(0 to 2, 1 to 4), videos.item(series).seasons.map { it.season to it.episodes })
        assertEquals(BuiltInStatus.NOT_STARTED, videos.status(series))
        assertTrue(videos.item(series).experiences.isEmpty())
        // The season starts again. Its line stays.
        videos.line(series, content("2020"), season = 1)
        videos.change { setEpisodes(series, 1, 0, seen = 4) }
        assertEquals(listOf(0), videos.item(series).seasons.map { it.season })
        assertEquals(1, videos.item(series).experiences.size)
    }

    @Test
    fun aPunchFromAnOldPageChangesNothing() = test {
        val series = videos.add(ItemKind.SERIES)
        videos.change { setEpisodes(series, 1, 5, seen = 0) }
        changedElsewhere { videos.calls.setEpisodes(series, 1, 3, seen = 2) }
        // The other device made the same change.
        videos.change { setEpisodes(series, 1, 5, seen = 4) }
        assertEquals(5, videos.item(series).episodesSeen(1))
    }

    @Test
    fun aSeasonHasItsOwnOpinionAndNotes() = test {
        val series = videos.add(ItemKind.SERIES)
        videos.change { setOpinion(series, opinion(20, "The series")) }
        videos.change { setPrivateNotes(series, "Of the series") }
        videos.change { setOpinion(series, opinion(33, "So far"), ofSeason = 2) }
        videos.change { setPrivateNotes(series, "Of season 2", ofSeason = 2) }
        videos.change { setPrivateNotes(series, "Of the specials", ofSeason = 0) }
        videos.change { setEpisodes(series, 2, 3, seen = 0) }
        val item = videos.item(series)
        assertEquals(opinion(20, "The series") to "Of the series", item.opinion to item.privateNotes)
        assertEquals(opinion(33, "So far") to "Of season 2", item.opinionOf(2) to item.privateNotesOf(2))
        assertEquals("Of the specials", item.privateNotesOf(0))
        assertEquals(3, item.episodesSeen(2))
        // An opinion and the episodes are in one row. None of them deletes the other one.
        videos.change { setOpinion(series, null, ofSeason = 2) }
        assertEquals(3, videos.item(series).episodesSeen(2))
        videos.change { setEpisodes(series, 2, 0, seen = 3) }
        assertEquals("Of season 2", videos.item(series).privateNotesOf(2))
        assertEquals(opinion(20, "The series"), videos.item(series).opinion)
    }

    // Crossed-out lines.

    @Test
    fun aCrossedOutLineComesBackWithAllItsFacts() = test {
        val series = videos.add(ItemKind.SERIES)
        val game = games.add(ItemKind.GAME)
        val watched = content("2025-03", 33, "Good", venue = Venue.CINEMA)
        val played = content("2024", minutes = 90, extent = PlayExtent.STORY)
        val line = videos.line(series, watched, season = 3)
        videos.change { setOpinion(series, opinion(30, "So far"), ofSeason = 3) }
        videos.change { setPrivateNotes(series, "Mine", ofSeason = 3) }
        val play = games.line(game, played)
        val before = videos.item(series).seasons

        videos.change { crossOutRead(line) }
        videos.change { setOpinion(series, null, ofSeason = 3) }
        videos.change { setPrivateNotes(series, null, ofSeason = 3) }
        games.change { crossOutRead(play) }
        assertTrue(videos.item(series).run { experiences.isEmpty() && seasons.isEmpty() })
        val lines = videos.item(series).crossedOut
        assertEquals(listOf(CrossedOutKind.EXPERIENCE, CrossedOutKind.NOTES, CrossedOutKind.OPINION), lines.map { it.kind })
        assertTrue(lines.all { it.presence.hasSeason && it.season == 3 })
        assertEquals(Venue.CINEMA, lines.first().venue)
        assertEquals(PlayExtent.STORY to 90, games.item(game).crossedOut.single().let { it.extent to it.minutes })

        for (crossed in lines) videos.change { restoreLine(crossed.id) }
        games.change { restoreLine(item(game).crossedOut.single().id) }
        assertEquals(listOf(3 to watched), videos.item(series).experiences.map { it.season to it.content })
        assertEquals(before, videos.item(series).seasons)
        assertEquals(listOf(played), games.item(game).experiences.map { it.content })
    }

    @Test
    fun aRestoredLineOfASeasonTakesThePlaceOnItsOwnCard() = test {
        val series = videos.add(ItemKind.SERIES)
        videos.change { setOpinion(series, opinion(20, "The series")) }
        videos.change { setPrivateNotes(series, "Of the series") }
        videos.change { setOpinion(series, opinion(30, "Old"), ofSeason = 1) }
        videos.change { setOpinion(series, null, ofSeason = 1) }
        videos.change { setOpinion(series, opinion(40, "New"), ofSeason = 1) }
        videos.change { restoreLine(videos.item(series).crossedOut.single().id) }
        assertEquals(opinion(30, "Old"), videos.item(series).opinionOf(1))
        assertEquals(opinion(20, "The series"), videos.item(series).opinion)
        assertEquals(listOf(1 to "New"), videos.item(series).crossedOut.map { it.season to it.text })
    }

    @Test
    fun aValueThatTheUserDidNotSeeStaysAsALine() = test {
        val game = games.add(ItemKind.GAME)
        val line = games.line(game, content("2020", minutes = 60))
        games.change { updateRead(line, content("2020", minutes = 90), seen = content("2020", minutes = 30)) }
        assertEquals(listOf(60), games.item(game).crossedOut.map { it.minutes })
        games.change { updateRead(line, content("2020", minutes = 120), seen = content("2020", minutes = 90)) }
        assertEquals(1, games.item(game).crossedOut.size)

        val series = videos.add(ItemKind.SERIES)
        videos.change { setOpinion(series, opinion(20, "First"), ofSeason = 1) }
        videos.change { setOpinion(series, opinion(24, "Second"), seen = null, ofSeason = 1) }
        assertEquals(listOf(1 to "First"), videos.item(series).crossedOut.map { it.season to it.text })
    }

    @Test
    fun eachSeasonHasItsOwnCard() = test {
        val series = videos.add(ItemKind.SERIES)
        repeat(MAX_LINES) { videos.change { crossOutRead(videos.line(series, content("2020"), season = 1)) } }
        val full = videos.line(series, content("2020"), season = 1)
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { videos.calls.crossOutRead(full) }
        videos.line(series, content("2022"))
        videos.line(series, content("2022"), season = 2)
        videos.change { crossOutRead(videos.line(series, content("2021"), season = 2)) }
        // The newer line of the complete series and the one of season 1 are on other cards.
        assertEquals(listOf(1), videos.item(series).crossedOut.filter { it.season == 2 }.map { it.experiencesAbove })
    }

    @Test
    fun aFinishedOpinionBecomesALineInOneStep() = test {
        val series = videos.add(ItemKind.SERIES)
        for (season in listOf(null, 1)) {
            videos.change { setOpinion(series, opinion(20, "So far"), ofSeason = season) }
            videos.calls.finishOpinion(series, content("2025", 20, "So far"), opinion(20, "So far"), season).also { with(videos) { it.change.applied() } }
            assertEquals(null, videos.item(series).opinionOf(season))
            assertEquals(emptyList(), videos.item(series).crossedOut)
        }
        assertEquals(2, videos.item(series).experiences.size)
        assertEquals(BuiltInStatus.FINISHED, videos.status(series))
        // Without an opinion, it is only a new line.
        videos.calls.finishOpinion(series, content("2026"), seen = null).also { with(videos) { it.change.applied() } }
        assertEquals(3, videos.item(series).experiences.size)

        // Another device wrote another opinion. It stays on the card as a crossed-out line, and a full card stops the call.
        repeat(MAX_LINES) { videos.change { setOpinion(series, opinion(30, "Other $it"), seen = null) } }
        val film = videos.add(ItemKind.FILM)
        videos.change { setOpinion(film, opinion(30, "Other")) }
        videos.calls.finishOpinion(film, content("2025", 20, "Mine"), opinion(20, "Mine")).also { with(videos) { it.change.applied() } }
        assertEquals(listOf("Other"), videos.item(film).crossedOut.map { it.text })
        repeat(MAX_LINES - 1) { videos.change { crossOutRead(videos.line(film, content("2020"))) } }
        videos.change { setOpinion(film, opinion(30, "Third")) }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { videos.calls.finishOpinion(film, content("2026"), opinion(8, "Mine")) }
        // The opinion that the user saw needs no space.
        videos.calls.finishOpinion(film, content("2026"), opinion(30, "Third")).also { with(videos) { it.change.applied() } }
        assertEquals(MAX_LINES, videos.item(film).crossedOut.size)
    }

    // Hours.

    @Test
    fun aGameHasHoursForEachPlayAndAnOwnTotal() = test {
        val game = games.add(ItemKind.GAME)
        games.line(game, content("2020", minutes = 60))
        assertFalse(games.item(game).presence.hasTotalMinutes)
        games.change { setTotalMinutes(game, 0, seen = null) }
        assertEquals(true to 0, games.item(game).let { it.presence.hasTotalMinutes to it.totalMinutes })
        games.change { setTotalMinutes(game, 6_000_000, seen = 0) }
        changedElsewhere { games.calls.setTotalMinutes(game, 5, seen = 0) }
        changedElsewhere { games.calls.setTotalMinutes(game, null, seen = null) }
        games.change { setTotalMinutes(game, null, seen = 6_000_000) }
        assertFalse(games.item(game).presence.hasTotalMinutes)
        assertEquals(60, games.item(game).experiences.single().content.minutes)
    }

    // Copies.

    @Test
    fun aGameHasOneEditionOnTheShelfAndMoreCopies() = test {
        val added = games.calls.addItem(games.shelf, 0, shownEdition = SWITCH).also { with(games) { it.change.applied() } }.itemId
        assertEquals(games(SWITCH), games.item(added).copies())
        games.change { setCopies(added, games(SWITCH, PC), seen = games(SWITCH)) }
        // Another copy takes the place on the shelf.
        games.change { setCopies(added, games(PC, SWITCH), seen = games(SWITCH, PC)) }
        assertEquals(games(PC, SWITCH), games.item(added).copies())
        changedElsewhere { games.calls.setCopies(added, games(null), seen = games(SWITCH, PC)) }
        games.change { setCopies(added, games(null), seen = games(PC, SWITCH)) }
        assertFalse(games.item(added).presence.hasEdition)
    }

    @Test
    fun anOwnPlatformHasANameAndACode() = test {
        val game = games.add(ItemKind.GAME)
        val typed = gameCopy("OTHER", "BIG_BOX", own = " Amiga " to "ami")
        games.change { setCopies(game, games(typed), seen = games(null)) }
        assertEquals("Amiga" to "AMI", games.item(game).edition.ownPlatform.let { it.name to it.code })
    }

    @Test
    fun filmsAndSeriesHaveMedia() = test {
        for (kind in listOf(ItemKind.FILM, ItemKind.SERIES)) {
            val item = videos.add(kind)
            val copies = videos(VideoMedium.UHD_BLU_RAY, VideoMedium.VHS)
            videos.change { setCopies(item, copies, seen = videos()) }
            assertEquals(copies, videos.item(item).copies())
        }
    }

    @Test
    fun wrongCopiesAreRejected() = test {
        val book = books.add(ItemKind.BOOK)
        val film = videos.add(ItemKind.FILM)
        val game = games.add(ItemKind.GAME)
        val twice = listOf(
            games(PC, PC), games(null, SWITCH, SWITCH),
            games(gameCopy("OTHER", "BIG_BOX", own = "Amiga" to "AMI"), gameCopy("OTHER", "BIG_BOX", own = "Amiga 500" to "ami")),
        )
        val wrong = listOf(
            games(gameCopy("SWITCH", "CARD_CASE", store = "GOG")), games(gameCopy("NOPE", "CARD_CASE")), games(gameCopy("PC", "NOPE")),
            games(gameCopy("PC", "DIGITAL", store = "NOPE")), games(gameCopy("SWITCH", "CARD_CASE", own = "Amiga" to "AMI")),
            games(gameCopy("OTHER", "BIG_BOX", own = "Amiga" to "PS2")), games(gameCopy("OTHER", "BIG_BOX", own = "" to "AMI")),
            Copies { holdings = listOf(Holding {}) }, videos(VideoMedium.UNSPECIFIED),
        )
        for (copies in twice + wrong) invalid { games.calls.setCopies(game, copies, seen = games(null)) }
        invalid { videos.calls.setCopies(film, videos(VideoMedium.DVD, VideoMedium.DVD), seen = videos()) }
        invalid { videos.calls.addItem(videos.shelf, 0, shownEdition = PC) }
        invalid { games.calls.addItem(games.shelf, 0, shownEdition = wrong.first().edition) }
        val tooMany = (0..50).map { gameCopy("OTHER", "BIG_BOX", own = "P$it" to "%03d".format(it)) }
        invalid { games.calls.setCopies(game, games(null, *tooMany.toTypedArray()), seen = games(null)) }
        games.change { setCopies(game, games(tooMany.first(), *tooMany.drop(1).toTypedArray()), seen = games(null)) }
        // The kind of the item decides.
        conflict { videos.calls.setCopies(film, games(PC), seen = videos()) }
        conflict { videos.calls.setCopies(film, games(null, PC), seen = videos()) }
        conflict { games.calls.setCopies(game, videos(VideoMedium.DVD), seen = games(null)) }
        conflict { books.calls.setCopies(book, videos(VideoMedium.DVD), seen = videos()) }
    }

    // The third position.

    @Test
    fun aFaceOutItemIsInNoStack() = test {
        val (first, second) = List(2) { games.add(ItemKind.GAME) }
        games.change { moveItem(first, games.shelf, 0, NEW_STACK) }
        games.change { moveItem(first, games.shelf, 0, FACE_OUT) }
        assertEquals(true to false, games.item(first).let { it.faceOut to it.presence.hasStackId })
        // Nothing can lie on it.
        assertStatus(GrpcStatusCode.ABORTED) { games.calls.moveItem(second, games.shelf, 1, onStackOf(first)) }
        // It keeps the position on each way without a pose.
        games.change { moveItem(first, games.shelf, 1) }
        games.change { putInCrate(first) }
        games.change { moveItem(first, CART, 0) }
        games.change { moveItem(first, games.shelf, 0) }
        assertTrue(games.item(first).faceOut)
        for (pose in listOf(STANDING, NEW_STACK)) {
            games.change { moveItem(first, games.shelf, 0, FACE_OUT) }
            games.change { moveItem(first, games.shelf, 0, pose) }
            assertFalse(games.item(first).faceOut)
        }
        invalid { games.calls.addItem(CART, 0, pose = FACE_OUT) }
        val added = games.calls.addItem(games.shelf, 0, pose = FACE_OUT).also { with(games) { it.change.applied() } }.itemId
        assertTrue(games.item(added).faceOut)
    }

    // The part of the cover.

    @Test
    fun eachPositionHasItsPartOfTheCover() = test {
        val film = videos.add(ItemKind.FILM, CART)
        val parts = crops(crop(0, 2_500, 7_500), crop(10_000, 0, 1), crop(1, 2, 3_333))
        videos.change { setCrops(film, parts) }
        assertEquals(parts, videos.item(film).coverCrops)
        for (wrong in listOf(crop(-1, 0, 1), crop(10_001, 0, 1), crop(0, -1, 1), crop(0, 0, 0), crop(0, 1, 10_000))) {
            for (value in listOf(crops(wrong), crops(lying = wrong), crops(poster = wrong))) invalid { videos.calls.setCrops(film, value) }
        }
        invalid { videos.calls.setCrops(film, crops(poster = crop(0, 0, 3_332))) }
        // The call replaces all parts.
        videos.change { setCrops(film, crops(lying = crop(1, 1, 1))) }
        assertEquals(crops(lying = crop(1, 1, 1)), videos.item(film).coverCrops)
        videos.change { setCrops(film, null) }
        assertFalse(videos.item(film).presence.hasCoverCrops)
    }

    @Test
    fun thePartsOfTheCoverKeepTheKeyOfTheirPicture() = test {
        val film = videos.add(ItemKind.FILM)
        for (key in listOf("", "a b", "../a", "x".repeat(101))) invalid { videos.calls.setCrops(film, crops(crop(0, 0, 1), key = key)) }
        invalid { videos.calls.setCrops(film, crops()) }
        for (key in listOf("0f".repeat(32), "cover-2")) {
            videos.change { setCrops(film, crops(poster = crop(0, 0, 5_000), key = key)) }
            assertEquals(key, videos.item(film).coverCrops.coverKey)
        }
    }

    @Test
    fun onlyAFilmAndASeriesHaveAPartForTheLid() = test {
        val poster = crops(poster = crop(0, 0, 5_000))
        for (kind in listOf(ItemKind.FILM, ItemKind.SERIES)) videos.add(kind).let { item -> videos.change { setCrops(item, poster) } }
        val (book, game) = books.add(ItemKind.BOOK) to games.add(ItemKind.GAME)
        conflict { books.calls.setCrops(book, poster) }
        conflict { games.calls.setCrops(game, poster) }
        books.change { setCrops(book, crops(crop(0, 0, 5_000))) }
        games.change { setCrops(game, crops(crop(0, 0, 5_000))) }
    }

    @Test
    fun onlyASeriesHasAPartForTheFrontOfItsCase() = test {
        val series = videos.add(ItemKind.SERIES)
        val parts = crops(poster = crop(0, 0, 5_000), front = front(0, 10_000, 3_333))
        videos.change { setCrops(series, parts) }
        assertEquals(parts, videos.item(series).coverCrops)
        for (wrong in listOf(front(-1, 0, 5_000), front(0, 10_001, 5_000), front(0, 0, 3_332), front(0, 0, 10_001))) {
            invalid { videos.calls.setCrops(series, crops(front = wrong)) }
        }
        val (film, book, game) = Triple(videos.add(ItemKind.FILM), books.add(ItemKind.BOOK), games.add(ItemKind.GAME))
        for ((room, item) in listOf(videos to film, books to book, games to game)) conflict { room.calls.setCrops(item, crops(front = front(0, 0, 5_000))) }
    }

    // The wishlist and the crate.

    @Test
    fun whatTheUserDidKeepsAnItemOffTheCart() = test {
        val series = videos.add(ItemKind.SERIES)
        val game = games.add(ItemKind.GAME)
        val steps = listOf<Triple<Room, suspend AccountCalls.() -> LibraryChange, suspend AccountCalls.() -> LibraryChange>>(
            Triple(videos, { addRead(series, content(null), 1).change }, { crossOutRead(item(series).experiences.single().id) }),
            Triple(videos, { setOpinion(series, opinion(8), ofSeason = 1) }, { setOpinion(series, null, ofSeason = 1) }),
            Triple(videos, { setEpisodes(series, 1, 1, 0) }, { setEpisodes(series, 1, 0, 1) }),
            Triple(games, { setTotalMinutes(game, 0, null) }, { setTotalMinutes(game, null, 0) }),
            Triple(games, { addRead(game, content(null, minutes = 5)).change }, { crossOutRead(item(game).experiences.single().id) }),
        )
        for ((room, touch, undo) in steps) {
            val item = if (room == videos) series else game
            room.change(touch)
            conflict { room.calls.moveItem(item, CART, 0) }
            room.change(undo)
            room.change { moveItem(item, CART, 0) }
            room.change { moveItem(item, room.shelf, 0) }
        }
    }

    @Test
    fun aWishHasCopiesAndNotesAndNothingElse() = test {
        val series = videos.add(ItemKind.SERIES)
        videos.change { setPrivateNotes(series, "Mine", ofSeason = 1) }
        videos.change { setCopies(series, videos(VideoMedium.DVD), seen = videos()) }
        videos.change { moveItem(series, CART, 0) }
        assertEquals("Mine" to videos(VideoMedium.DVD), videos.item(series).let { it.privateNotesOf(1) to it.copies() })
        videos.change { setPrivateNotes(series, "Yours", ofSeason = 1) }
        videos.change { setCopies(series, videos(), seen = videos(VideoMedium.DVD)) }
        conflict { videos.calls.setEpisodes(series, 1, 1, 0) }
        conflict { videos.calls.setOpinion(series, opinion(8), ofSeason = 1) }
        conflict { videos.calls.addRead(series, content(null), 1) }
        val game = games.add(ItemKind.GAME, CART)
        conflict { games.calls.setTotalMinutes(game, 5, null) }
    }

    @Test
    fun anItemInTheCrateKeepsEverythingAndChangesNothing() = test {
        val series = videos.add(ItemKind.SERIES)
        videos.line(series, content("2020", venue = Venue.HOME), season = 1)
        videos.change { setEpisodes(series, 2, 3, 0) }
        videos.change { setCopies(series, videos(VideoMedium.DVD), seen = videos()) }
        val before = videos.item(series)
        videos.change { putInCrate(series) }
        conflict { videos.calls.setEpisodes(series, 2, 4, 3) }
        conflict { videos.calls.setCopies(series, videos(), seen = videos(VideoMedium.DVD)) }
        conflict { videos.calls.setCrops(series, null) }
        conflict { videos.calls.addRead(series, content("2020"), 1) }
        videos.change { moveItem(series, videos.shelf, 0) }
        assertEquals(before, videos.item(series))
    }

    // The database.

    @Test
    fun databaseRejectsBrokenInvariants() = test {
        val book = books.add(ItemKind.BOOK)
        val film = videos.add(ItemKind.FILM)
        val series = videos.add(ItemKind.SERIES)
        val game = games.add(ItemKind.GAME)
        val wish = games.add(ItemKind.GAME, CART)
        fun line(item: String, kind: String, columns: String, values: String) =
            "INSERT INTO experience (id, item_id, kind, $columns) VALUES (gen_random_uuid(), '$item', '$kind', $values)"
        fun crossed(item: String, kind: String, columns: String, values: String) =
            "INSERT INTO crossed_out_line (id, item_id, item_kind, $columns) VALUES (gen_random_uuid(), '$item', '$kind', $values)"
        fun holding(item: String, kind: String, columns: String, values: String) =
            "INSERT INTO holding (item_id, kind, position, $columns) VALUES ('$item', '$kind', 0, $values)"
        fun change(item: String, values: String) = "UPDATE item SET $values WHERE id = '$item'"
        val statements = listOf(
            // A fact belongs to its kind, and the kind is the one of the item.
            line(film, "FILM", "season", "1"), line(film, "SERIES", "season", "1"), line(series, "SERIES", "season", "-1"),
            line(book, "BOOK", "venue", "'HOME'"), line(game, "GAME", "venue", "'HOME'"), line(film, "FILM", "venue", "'MOON'"),
            line(film, "FILM", "minutes", "1"), line(book, "BOOK", "extent", "'STORY'"), line(game, "GAME", "minutes", "-1"),
            line(game, "GAME", "extent", "'HALF'"), line(film, "FILM", "rating_quarters", "41"),
            crossed(film, "FILM", "kind, experience_sequence, season", "'EXPERIENCE', 1, 1"),
            crossed(film, "FILM", "kind, experience_sequence, minutes", "'EXPERIENCE', 1, 1"),
            crossed(game, "GAME", "kind, experience_sequence, venue", "'EXPERIENCE', 1, 'HOME'"),
            crossed(film, "FILM", "kind, text, venue", "'OPINION', 'x', 'HOME'"), crossed(game, "GAME", "kind, text, minutes", "'NOTES', 'x', 1"),
            crossed(film, "SERIES", "kind, text", "'NOTES', 'x'"),
            // The progress of a season.
            "INSERT INTO season_progress (item_id, season, episodes) VALUES ('$film', 1, 1)",
            "INSERT INTO season_progress (item_id, season, episodes) VALUES ('$series', 1, -1)",
            "INSERT INTO season_progress (item_id, season, episodes) VALUES ('$series', 1, 0)",
            "INSERT INTO season_progress (item_id, season, opinion_rating_quarters) VALUES ('$series', 1, 3)",
            "INSERT INTO private_notes (item_id, kind, season, text) VALUES ('$film', 'FILM', 1, 'x')",
            "INSERT INTO private_notes (item_id, kind, text) VALUES ('$film', 'FILM', 'x'), ('$film', 'FILM', 'y')",
            // Copies.
            holding(book, "BOOK", "medium", "'DVD'"), holding(film, "FILM", "platform, case_family", "'PC', 'DIGITAL'"),
            holding(game, "GAME", "medium", "'DVD'"), holding(game, "GAME", "platform", "'PC'"), holding(film, "GAME", "platform, case_family", "'PC', 'DIGITAL'"),
            holding(game, "GAME", "platform, case_family, store", "'SWITCH', 'CARD_CASE', 'GOG'"),
            holding(game, "GAME", "platform, case_family, own_name", "'OTHER', 'BIG_BOX', 'Amiga'"),
            holding(game, "GAME", "platform, case_family, own_name, own_code", "'PC', 'BIG_BOX', 'Amiga', 'AMI'"),
            "INSERT INTO holding (item_id, kind, position, medium) VALUES ('$film', 'FILM', 0, 'DVD'), ('$film', 'FILM', 1, 'DVD')",
            // The item.
            change(film, "edition_platform = 'PC', edition_case = 'DIGITAL'"), change(game, "edition_platform = 'PC'"), change(game, "edition_store = 'GOG'"),
            change(game, "edition_own_name = 'Amiga', edition_own_code = 'AMI'"),
            change(film, "total_minutes = 1"), change(game, "total_minutes = -1"), change(wish, "total_minutes = 1"),
            change(game, "face_out = true, stack_id = gen_random_uuid()"),
            change(film, "built_in_status = 'WAITING'"), change(series, "built_in_status = 'ENDLESS'"), change(book, "built_in_status = 'UNREAD'"),
            change(film, "crops_cover_key = 'a', standing_crop = '{1,2}'"), change(film, "crops_cover_key = 'a', standing_crop = '{1,2,NULL}'"),
            change(film, "crops_cover_key = 'a', lying_crop = '{0,1,10000}'"), change(film, "crops_cover_key = 'a', lying_crop = '{0,0,0}'"),
            change(film, "crops_cover_key = 'a', poster_crop = '{0,1,10000}'"), change(film, "crops_cover_key = 'a', poster_crop = '{1,5000}'"),
            change(game, "crops_cover_key = 'a', poster_crop = '{0,0,5000}'"), change(book, "crops_cover_key = 'a', poster_crop = '{0,0,5000}'"),
            change(film, "crops_cover_key = 'a', poster_crop = '{0,0,3332}'"), change(film, "crops_cover_key = 'a', front_crop = '{0,0,5000}'"),
            change(series, "crops_cover_key = 'a', front_crop = '{0,0,3332}'"), change(series, "crops_cover_key = 'a', front_crop = '{0,10001,5000}'"),
            change(series, "crops_cover_key = 'a', front_crop = '{0,5000}'"), change(series, "front_crop = '{0,0,5000}'"),
            // A part and the key of its picture are there together.
            change(film, "poster_crop = '{0,0,5000}'"), change(film, "crops_cover_key = 'a'"), change(film, "crops_cover_key = 'a b', poster_crop = '{0,0,5000}'"),
        )
        val notRejected = statements.map { sql -> sql to runCatching { server.execute(sql) }.exceptionOrNull() }
            .filterNot { (_, failure) -> (failure as? SQLException)?.sqlState?.startsWith("23") == true }
        assertEquals(emptyList(), notRejected)
    }
}
