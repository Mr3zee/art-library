package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedPose
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.Shelf
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertSame

class VisitedRoomsTest {
    private fun room(first: List<VisitedPose>, second: List<VisitedPose> = emptyList()): VisitedLibrary {
        val lists = listOf("a" to first, "b" to second).map { (name, poses) -> poses.mapIndexed { index, pose -> VisitedItem("$name$index", VisitedEdition("T"), pose = pose) } }
        val shelves = lists.mapIndexed { index, items -> Shelf("$index", "Shelf", items.map { it.id }) }
        return VisitedLibrary("Ann", shelves, cart = null, lists.flatten(), customStatuses = emptyList())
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

    @Test
    fun keepsThePartsOfTheCover() {
        val room = room(listOf(VisitedPose.LYING))
        val cropped = room.copy(items = room.items.map { it.copy(standingCrop = CoverCrop(1, 2, 3), lyingCrop = CoverCrop(4, 5, 6)) })
        assertEquals(CoverCrop(1, 2, 3) to CoverCrop(4, 5, 6), VisitedRooms().toLibrary(cropped).items.single().run { standingCrop to lyingCrop })
    }
}
