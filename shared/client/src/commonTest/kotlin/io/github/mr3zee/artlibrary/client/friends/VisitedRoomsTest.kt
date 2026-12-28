package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.friends.VisitedCover
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedMedia
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedPose
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.friends.VisitedSeason
import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.CoverCrops
import io.github.mr3zee.artlibrary.api.library.FrontCrop
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.SeasonProgress
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.cropsOf
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

class VisitedRoomsTest {
    private fun room(first: List<VisitedPose>, second: List<VisitedPose> = emptyList()): VisitedLibrary {
        val lists = listOf("a" to first, "b" to second).map { (name, poses) -> poses.mapIndexed { index, pose -> VisitedItem("$name$index", VisitedEdition("T"), pose = pose) } }
        val shelves = lists.mapIndexed { index, items -> Shelf("$index", "Shelf", items.map { it.id }) }
        return VisitedLibrary("Ann", Wing.BOOKS, listOf(Wing.BOOKS), shelves, cart = null, lists.flatten(), customStatuses = emptyList())
    }

    private fun stacks(room: VisitedLibrary) = VisitedRooms().toLibrary(room).items.map { it.stackId }

    @Test
    fun theBottomItemNamesTheStack() {
        val poses = listOf(VisitedPose.LYING, VisitedPose.ON_ITEM_BEFORE, VisitedPose.LYING, VisitedPose.ON_ITEM_BEFORE, VisitedPose.STANDING, VisitedPose.FACE_OUT)
        assertEquals(listOf("a0", "a0", "a2", "a2", null, null), stacks(room(poses)))
        assertEquals(listOf(5), VisitedRooms().toLibrary(room(poses)).items.withIndex().filter { it.value.faceOut }.map { it.index })
    }

    /** Another instance can send each value. A stack never goes over the end of a shelf. */
    @Test
    fun anItemOnNothingStartsAStack() {
        val on = VisitedPose.ON_ITEM_BEFORE
        assertEquals(listOf("a0", null, "a2", "a2", "b0", "b0"), stacks(room(listOf(on, VisitedPose.STANDING, on, on), listOf(on, on))))
    }

    @Test
    fun aNewBottomGivesNewItems() {
        val rooms = VisitedRooms()
        val before = room(listOf(VisitedPose.LYING, VisitedPose.ON_ITEM_BEFORE))
        val first = rooms.toLibrary(before).items
        assertSame(first[1], rooms.toLibrary(before).items[1])
        val after = before.copy(shelves = before.shelves.map { shelf -> shelf.copy(itemIds = shelf.itemIds.drop(1)) }, items = before.items.drop(1))
        assertEquals(listOf("a1"), rooms.toLibrary(after).items.map { it.stackId })
    }

    /** The view models of the own rooms draw the room of a friend, so each fact has the place that it has in an own room. */
    @Test
    fun aFilmASeriesAndAGameKeepTheirFacts() {
        val copy = GameCopy(GameEdition(GamePlatform.PSP, GameCase.HANDHELD_CASE))
        val visited = listOf(
            VisitedItem("f", VisitedMedia("Film", 1984, details = RecordDetails.Film(listOf("A"), 116)), reads = listOf(VisitedRead("2024", venue = Venue.CINEMA)),
                copies = Copies(holdings = listOf(Holding.Video(VideoMedium.DVD)))),
            VisitedItem("s", VisitedMedia("Series", details = RecordDetails.Series(listOf("B"), listOf(Season(1)))), reads = listOf(VisitedRead(season = 1)),
                seasons = listOf(VisitedSeason(2, 3, VisitedOpinion(review = "Slow")))),
            VisitedItem("g", VisitedMedia("Game", details = RecordDetails.Game(listOf("C"))), reads = listOf(VisitedRead(extent = PlayExtent.STORY, minutes = 60)),
                copies = Copies(edition = copy), ownTotalMinutes = 90),
        )
        val library = VisitedRooms().toLibrary(
            VisitedLibrary("Ann", Wing.VIDEO, listOf(Wing.VIDEO), listOf(Shelf("1", "Shelf", visited.map { it.id })), items = visited),
        )
        assertEquals(Wing.VIDEO, library.wing)
        assertEquals(emptyList(), library.editions)
        assertEquals(visited.map { it.id to it.record.title }, library.records.map { it.id to it.title })
        assertEquals(visited.map { assertIs<VisitedMedia>(it.record).details }, library.records.map { it.details })
        assertTrue(library.records.none { it.manual })
        val (film, series, game) = library.items
        assertEquals(listOf(ItemKind.FILM, ItemKind.SERIES, ItemKind.GAME), library.items.map { it.kind })
        assertEquals(listOf("f", "s", "g"), library.items.map { it.recordId })
        assertEquals(Venue.CINEMA to listOf(Holding.Video(VideoMedium.DVD)), film.reads.single().venue to film.holdings)
        assertEquals(1 to listOf(SeasonProgress(2, 3, Opinion(review = "Slow"))), series.reads.single().season to series.seasons)
        assertEquals(PlayExtent.STORY to 60, game.reads.single().run { extent to minutes })
        assertEquals(copy to 90, game.edition to game.ownTotalMinutes)
    }

    /** A friend's wheel has the gaps of its owner (P-243). Without good numbers, the items fill the trays from the start. */
    @Test
    fun theThingsAreOnTheTraysOfTheFriend() {
        fun trays(vararg trays: Int?): List<Int> {
            val items = trays.mapIndexed { index, tray -> VisitedItem("w$index", VisitedEdition("T"), tray = tray) }
            val room = VisitedLibrary("Ann", Wing.BOOKS, listOf(Wing.BOOKS), emptyList(), cart = items.map { it.id }, items = items)
            return VisitedRooms().toLibrary(room).cartTrays
        }
        assertEquals(listOf(1, 1, 4), trays(1, 1, 4))
        assertEquals(emptyList(), trays(null, null))
        assertEquals(emptyList(), trays(0, null, 1))
        assertEquals(emptyList(), trays(2, 1))
    }

    @Test
    fun keepsThePartsOfTheCover() {
        val room = room(listOf(VisitedPose.LYING))
        val record = VisitedEdition("T", cover = VisitedCover(400, 600, listOf("#112233"), "/s", "/m", "/l"))
        val cropped = room.copy(items = room.items.map { it.copy(record = record, standingCrop = CoverCrop(1, 2, 3), posterCrop = CoverCrop(4, 5, 6), frontCrop = FrontCrop(7, 8, 9)) })
        val library = VisitedRooms().toLibrary(cropped)
        assertEquals(
            CoverCrops("", standing = CoverCrop(1, 2, 3), poster = CoverCrop(4, 5, 6), front = FrontCrop(7, 8, 9)),
            library.items.single().cropsOf(library.editions.single().cover),
        )
        assertNull(VisitedRooms().toLibrary(room).items.single().coverCrops)
    }
}
