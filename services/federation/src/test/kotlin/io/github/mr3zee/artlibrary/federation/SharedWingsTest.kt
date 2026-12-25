package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.federation.remote.AskedWing
import io.github.mr3zee.artlibrary.federation.remote.ownFeatures
import io.github.mr3zee.artlibrary.federation.v1.Wing as ProtoWing
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.Wing as LibraryWing
import kotlin.test.Test
import kotlin.test.assertEquals

/** What the instance of a friend knows. The wings that the owner shares are a parameter here, because only `library` has the rule for them. */
class SharedWingsTest {
    private val all = Wing.entries.toSet()
    private val allFeatures = listOf("wing-video", "wing-games")

    private val allShared = listOf(LibraryWing.BOOKS, LibraryWing.VIDEO, LibraryWing.GAMES)

    private fun shown(features: List<String>, shared: List<LibraryWing> = allShared) = AskedWing(ProtoWing.BOOKS, features).shownWings(shared)

    @Test
    fun aFriendSeesOnlyTheWingsThatTheirInstanceKnows() {
        assertEquals(listOf(ProtoWing.BOOKS), shown(emptyList()))
        assertEquals(listOf(ProtoWing.BOOKS), shown(listOf("friend-invites", "wing-music")))
        assertEquals(listOf(ProtoWing.BOOKS, ProtoWing.GAMES), shown(listOf("wing-games")))
        assertEquals(listOf(ProtoWing.BOOKS, ProtoWing.VIDEO, ProtoWing.GAMES), shown(allFeatures))
    }

    /** A feature that the friend claims opens nothing. */
    @Test
    fun aClosedWingStaysClosedForEachFeature() {
        assertEquals(listOf(ProtoWing.BOOKS), shown(allFeatures, shared = listOf(LibraryWing.BOOKS)))
        assertEquals(listOf(ProtoWing.GAMES), shown(allFeatures, shared = listOf(LibraryWing.GAMES)))
        assertEquals(emptyList(), shown(allFeatures, shared = emptyList()))
    }

    @Test
    fun theWingsKeepTheOrderOfTheRooms() {
        assertEquals(listOf(ProtoWing.GAMES, ProtoWing.BOOKS), shown(listOf("wing-games"), shared = allShared.reversed()))
    }

    /** `library` gets no name of a wing that the friend's instance doesn't know, so it has the answer of a closed wing, with the counter 0. */
    @Test
    fun theLibraryGetsOnlyAWingThatTheFriendKnows() {
        fun asked(wing: ProtoWing, features: List<String>) = AskedWing(wing, features).ofLibrary
        assertEquals(allShared, listOf(ProtoWing.BOOKS, ProtoWing.VIDEO, ProtoWing.GAMES).map { asked(it, allFeatures) })
        assertEquals(LibraryWing.BOOKS, asked(ProtoWing.BOOKS, emptyList()))
        assertEquals(LibraryWing.UNSPECIFIED, asked(ProtoWing.VIDEO, listOf("wing-games")))
        for (wing in listOf(ProtoWing.UNSPECIFIED, ProtoWing.UNRECOGNIZED(9))) assertEquals(LibraryWing.UNSPECIFIED, asked(wing, allFeatures), "$wing")
    }

    @Test
    fun theKindsComeWithTheWings() {
        fun kinds(vararg features: String) = AskedWing(ProtoWing.BOOKS, features.toList()).knownKinds
        assertEquals(listOf(ItemKind.BOOK), kinds("wing-music"))
        assertEquals(listOf(ItemKind.BOOK, ItemKind.FILM, ItemKind.SERIES), kinds("wing-video"))
        assertEquals(listOf(ItemKind.BOOK, ItemKind.FILM, ItemKind.SERIES, ItemKind.GAME), kinds("wing-video", "wing-games"))
    }

    @Test
    fun usesAtMostTheFeaturesOfTheContract() {
        val many = List(100) { "x$it" }
        assertEquals(listOf(ProtoWing.BOOKS), shown(many + "wing-video"))
        assertEquals(listOf(ProtoWing.BOOKS, ProtoWing.VIDEO), shown(many.drop(1) + "wing-video"))
    }

    @Test
    fun anInstanceNamesOnlyItsOpenWings() {
        assertEquals(listOf("friend-invites"), ownFeatures(setOf(Wing.BOOKS)))
        assertEquals(listOf("friend-invites", "wing-video", "wing-games"), ownFeatures(all))
    }
}
