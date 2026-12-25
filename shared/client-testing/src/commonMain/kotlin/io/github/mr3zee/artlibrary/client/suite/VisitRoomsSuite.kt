package io.github.mr3zee.artlibrary.client.suite

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.VisitResponse
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedMedia
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.friends.VisitedSeason
import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.SetCopiesRequest
import io.github.mr3zee.artlibrary.api.library.SetEpisodesRequest
import io.github.mr3zee.artlibrary.api.library.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.deleteItem
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull

/** What a friend sees of the rooms for films and games, with a friendship on one instance. [VisitApiSuite] has the rules that are the same in each room. */
abstract class VisitRoomsSuite : FriendsSuite() {
    /** @param wings the wings that the instance has */
    protected abstract fun newGateway(wings: Set<Wing>): GatewayApi

    /** Ann has all rooms, confirmed "What friends see", and Bob visits. */
    private fun test(block: suspend () -> Unit) = run {
        register("ann", "bob")
        person("ann") {
            for (wing in listOf(Wing.GAMES, Wing.VIDEO)) wings.openWing(wing)
            sharing.setSwitches(SharingSwitches.DEFAULT)
        }
        befriend("ann", "bob")
        block()
    }

    private suspend fun visit(wing: Wing, knownVersion: String? = null, friend: String = "ann"): VisitResponse =
        friend("bob", friend).id.let { person("bob") { visits.visit(it, knownVersion, wing) } }

    private suspend fun room(wing: Wing): VisitedLibrary = assertNotNull(visit(wing).library)
    private suspend fun switches(switches: SharingSwitches) = person("ann") { sharing.setSwitches(switches) }

    /** Adds a manual record for Ann to the first shelf. Returns the item ID. */
    private suspend fun add(title: String, details: RecordDetails, edition: GameCopy? = null): String = person("ann") {
        val record = records.createManual(ManualRecordRequest(title, originalTitle = "Original", year = 1984, details = details))
        val room = library(if (details is RecordDetails.Game) Wing.GAMES else Wing.VIDEO)
        room.addItem(record.id, ItemTarget(ItemPlace.OnShelf(room.getLibrary().shelves.first().id), Int.MAX_VALUE), edition).itemId
    }

    private suspend fun addFilm(title: String = "Film") = add(title, RecordDetails.Film(listOf("Director"), runtimeMinutes = 116))
    private suspend fun addSeries() =
        add("Series", RecordDetails.Series(listOf("Creator"), listOf(Season(1, "First", episodes = 8, year = 1984), Season(2, episodes = 6))))

    private suspend fun addGame() =
        add("Game", RecordDetails.Game(listOf("Studio"), publishers = listOf("Publisher"), editions = listOf(onDisc.edition)), onDisc)

    @Test
    fun showsAFilmAndASeriesWithTheirFacts() = test {
        val film = addFilm()
        val series = addSeries()
        person("ann") {
            library(Wing.VIDEO).run {
                addRead(film, ReadRequest("2024-05-01", ratingQuarters = 32, review = "Loud", venue = Venue.CINEMA))
                setCopies(film, SetCopiesRequest(Copies(holdings = listOf(Holding.Video(VideoMedium.DVD))), shown = Copies()))
                addRead(series, ReadRequest("2023", venue = Venue.HOME), season = 1)
                setEpisodesSeen(series, season = 2, SetEpisodesRequest(4, shown = 0))
                setOpinion(series, OpinionRequest(28, "Slow"), season = 2)
            }
        }
        val room = room(Wing.VIDEO)
        assertEquals(Wing.VIDEO to true, room.wing to room.isThere)
        val (first, second) = room.items
        assertEquals(VisitedMedia("Film", 1984, details = RecordDetails.Film(listOf("Director"), 116)), first.record)
        assertEquals(listOf(VisitedRead("2024-05-01", 32, "Loud", venue = Venue.CINEMA)), first.reads)
        assertEquals(Copies(holdings = listOf(Holding.Video(VideoMedium.DVD))), first.copies)
        assertEquals(ItemKind.SERIES, second.kind)
        assertEquals(RecordDetails.Series(listOf("Creator"), listOf(Season(1, "First", 8, 1984), Season(2, episodes = 6))), assertIs<VisitedMedia>(second.record).details)
        assertEquals(listOf(VisitedRead("2023", season = 1, venue = Venue.HOME)), second.reads)
        assertEquals(listOf(VisitedSeason(2, 4, VisitedOpinion(28, "Slow"))), second.seasons)
    }

    /** The friend sees which edition is on the shelf. The publishers and the editions of the record have no use in the room, so they aren't in the answer. */
    @Test
    fun showsAGameWithItsFacts() = test {
        val game = addGame()
        person("ann") {
            library(Wing.GAMES).run {
                addRead(game, ReadRequest("2024", ratingQuarters = 36, extent = PlayExtent.STORY, minutes = 900))
                setTotalMinutes(game, SetTotalMinutesRequest(2_000))
            }
        }
        val item = room(Wing.GAMES).items.single()
        assertEquals(VisitedMedia("Game", 1984, details = RecordDetails.Game(listOf("Studio"))), item.record)
        assertEquals(onDisc, item.copies.edition)
        assertEquals(listOf(VisitedRead("2024", 36, extent = PlayExtent.STORY, minutes = 900)), item.reads)
        assertEquals(2_000, item.ownTotalMinutes)
    }

    @Test
    fun eachSwitchRemovesItsNewFacts() = test {
        val series = addSeries()
        val game = addGame()
        person("ann") {
            library(Wing.VIDEO).run {
                addRead(series, ReadRequest("2023", venue = Venue.HOME), season = 1)
                setEpisodesSeen(series, season = 2, SetEpisodesRequest(4, shown = 0))
                setOpinion(series, OpinionRequest(28, "Slow"), season = 2)
            }
            library(Wing.GAMES).run {
                addRead(game, ReadRequest("2024", extent = PlayExtent.STORY, minutes = 900))
                setTotalMinutes(game, SetTotalMinutesRequest(2_000))
            }
        }
        val all = SharingSwitches.DEFAULT
        switches(all.copy(showDates = false))
        // The season of a line stays, because it isn't a date.
        assertEquals(listOf(VisitedRead(season = 1)), room(Wing.VIDEO).items.single().reads)
        switches(all.copy(showRatings = false))
        assertEquals(listOf(VisitedSeason(2, 4, VisitedOpinion(review = "Slow"))), room(Wing.VIDEO).items.single().seasons)
        switches(all.copy(showReviews = false))
        assertEquals(listOf(VisitedSeason(2, 4, VisitedOpinion(28))), room(Wing.VIDEO).items.single().seasons)
        switches(all.copy(showProgress = false))
        assertEquals(emptyList(), room(Wing.VIDEO).items.single().seasons)
        val item = room(Wing.GAMES).items.single()
        assertEquals(listOf(VisitedRead("2024")) to null, item.reads to item.ownTotalMinutes)
    }

    @Test
    fun aHiddenFilmLooksAsADeletedOne() = test {
        addFilm("Shown")
        val film = addFilm("Hidden")
        person("ann") { sharing.setHidden(film, true) }
        val hidden = visit(Wing.VIDEO)
        assertEquals(listOf("Shown"), hidden.library?.items?.map { it.record.title })
        person("ann") { library(Wing.VIDEO).deleteItem(film) }
        assertEquals(hidden, visit(Wing.VIDEO))
    }

    /** The visitor gets the rooms in the order of the owner, and in each room the same list. */
    @Test
    fun listsTheRoomsThatTheOwnerShows() = test {
        suspend fun lists() = Wing.entries.map { room(it).wings }.distinct().single()
        assertEquals(listOf(Wing.BOOKS, Wing.GAMES, Wing.VIDEO), lists())
        person("ann") { wings.reorderWings(listOf(Wing.VIDEO, Wing.BOOKS, Wing.GAMES)) }
        assertEquals(listOf(Wing.VIDEO, Wing.BOOKS, Wing.GAMES), lists())
        person("ann") { sharing.setWingShared(Wing.BOOKS, false) }
        assertEquals(listOf(Wing.VIDEO, Wing.GAMES), lists())
    }

    /** The answer never tells whether the owner closed the room, never opened it, or never confirmed the card "What friends see". */
    @Test
    fun aRoomThatIsNotThereHasOneAnswer() = test {
        addFilm()
        person("ann") {
            sharing.setWingShared(Wing.VIDEO, false)
            sharing.setWingShared(Wing.GAMES, false)
        }
        val closed = visit(Wing.VIDEO)
        val library = assertNotNull(closed.library)
        assertFalse(library.isThere)
        assertEquals(VisitedLibrary("ANN", Wing.VIDEO, listOf(Wing.BOOKS), shelves = emptyList(), items = emptyList()), library)

        for (name in listOf("dan", "eve")) {
            person("bob") { auth.register(RegisterRequest(name, "correct horse", "ANN")) }
            person(name) { wings.openWing(Wing.BOOKS) }
        }
        person("dan") { sharing.setSwitches(SharingSwitches.DEFAULT) }
        person("eve") { wings.openWing(Wing.VIDEO) }
        befriend("dan", "bob")
        befriend("eve", "bob")
        assertEquals(closed, visit(Wing.VIDEO, friend = "dan"))
        // Eve shows no room at all, so also the list of the rooms is empty.
        assertEquals(library.copy(wings = emptyList()), visit(Wing.VIDEO, friend = "eve").library)
        // Nothing in the closed room changes the answer.
        addFilm("Later")
        assertEquals(VisitResponse(closed.version), visit(Wing.VIDEO, closed.version))
    }

    /** A visitor whose instance doesn't have the wing gets the same answer, and the list doesn't have the wing. */
    @Test
    fun aRoomThatTheInstanceDoesNotHaveIsNotThere() = run {
        val gateway = newGateway(setOf(Wing.BOOKS, Wing.VIDEO))
        for (name in listOf("ann", "bob")) {
            gateway.auth.register(RegisterRequest(name, "correct horse", "ANN"))
            for (wing in listOf(Wing.BOOKS, Wing.VIDEO)) gateway.wings.openWing(wing)
            gateway.sharing.setSwitches(SharingSwitches.DEFAULT)
        }
        gateway.friends.sendRequest("ann")
        gateway.auth.login(LoginRequest("ann", "correct horse"))
        val friend = gateway.friends.acceptLetter(gateway.friends.getFriends().letters.single().id).friends.single().id
        val games = assertNotNull(gateway.visits.visit(friend, wing = Wing.GAMES).library)
        gateway.sharing.setSwitches(SharingSwitches.DEFAULT)
        assertEquals(VisitedLibrary("ANN", Wing.GAMES, listOf(Wing.BOOKS, Wing.VIDEO), shelves = emptyList(), items = emptyList()), games)
    }

    /** The versions of two rooms are different, so a version of one room never confirms another one. */
    @Test
    fun aVersionBelongsToOneRoom() = test {
        val versions = Wing.entries.associateWith { visit(it).version }
        for (wing in Wing.entries) for ((other, version) in versions) assertEquals(wing != other, visit(wing, version).library != null, "$wing $other")
    }

    @Test
    fun aPageOfOneRoomDoesNotOpenAnotherOne() = test {
        val film = addFilm()
        person("ann") {
            repeat(50) { library(Wing.VIDEO).addRead(film, ReadRequest("2025", review = "$it".padEnd(10_000, 'ж'))) }
        }
        val friend = friend("bob", "ann").id
        person("bob") {
            val page = assertNotNull(visits.firstPage(friend, Wing.VIDEO).nextPage)
            visits.nextPage(friend, Wing.VIDEO, page)
            for (wing in Wing.entries - Wing.VIDEO) assertError(409, ApiErrorCode.FRIEND_LIBRARY_CHANGED) { visits.nextPage(friend, wing, page) }
        }
    }

    private companion object {
        val onDisc = GameCopy(GameEdition(GamePlatform.PLAYSTATION_2, GameCase.DVD_CASE))
    }
}
