package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.federation.remote.AskedWing
import io.github.mr3zee.artlibrary.federation.remote.ownFeatures
import io.github.mr3zee.artlibrary.federation.v1.Wing as ProtoWing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Which wings a friend sees. The wings of the instance are a parameter here. */
class SharedWingsTest {
    private val all = Wing.entries.toSet()
    private val allFeatures = listOf("wing-video", "wing-games")

    private fun shown(features: List<String>, open: Set<Wing> = all) = AskedWing(ProtoWing.BOOKS, features, open).shownWings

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
        assertEquals(listOf(ProtoWing.BOOKS), shown(allFeatures, open = setOf(Wing.BOOKS)))
        assertFalse(AskedWing(ProtoWing.VIDEO, allFeatures, setOf(Wing.BOOKS)).isShown)
        assertTrue(AskedWing(ProtoWing.BOOKS, emptyList(), setOf(Wing.BOOKS)).isShown)
    }

    @Test
    fun aWingWithoutANameIsNeverShown() {
        for (wing in listOf(ProtoWing.UNSPECIFIED, ProtoWing.UNRECOGNIZED(9))) assertFalse(AskedWing(wing, allFeatures, all).isShown, "$wing")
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
