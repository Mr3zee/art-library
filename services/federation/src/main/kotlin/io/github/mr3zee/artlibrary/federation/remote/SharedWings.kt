package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.federation.v1.Wing as ProtoWing

/** The limit of the contract. */
private const val MAX_FEATURES = 100

/** The name in `GetCapabilitiesResponse.features` of an instance that has the wing. Each instance has books. */
private val Wing.feature: String?
    get() = when (this) {
        Wing.BOOKS -> null
        Wing.VIDEO -> "wing-video"
        Wing.GAMES -> "wing-games"
    }

private fun Wing.toProto(): ProtoWing = when (this) {
    Wing.BOOKS -> ProtoWing.BOOKS
    Wing.VIDEO -> ProtoWing.VIDEO
    Wing.GAMES -> ProtoWing.GAMES
}

/** What this instance tells another one about itself: in `GetCapabilities`, and in each read of a library. */
internal fun ownFeatures(open: Set<Wing>): List<String> = listOf(FRIEND_INVITES) + open.mapNotNull { it.feature }

/**
 * The wing that a friend asks for. This class is the only rule for which wings a friend sees.
 *
 * A closed wing, a wing that the instance of the friend doesn't know, and a number that no release has are all "not shown". The answer is the same
 * for each of them, so it doesn't tell the friend what the owner has (P-046).
 *
 * @param open the wings that this instance has
 * @param features the features of the friend's instance. They aren't trusted. A false list shows only what the friend can see with another release.
 */
internal class AskedWing(val wing: ProtoWing, features: List<String>, open: Set<Wing>) {
    /** All wings that the friend sees. */
    val shownWings: List<ProtoWing> = features.take(MAX_FEATURES).let { known ->
        open.filter { it.feature == null || it.feature in known }.map { it.toProto() }
    }

    val isShown: Boolean get() = wing in shownWings

    companion object {
        /** For a friend on this instance. */
        fun ownBooks(open: Set<Wing>) = AskedWing(ProtoWing.BOOKS, ownFeatures(open), open)
    }
}
