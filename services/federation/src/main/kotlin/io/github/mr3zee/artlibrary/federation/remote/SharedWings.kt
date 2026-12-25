package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.wingOf
import io.github.mr3zee.artlibrary.federation.v1.Wing as ProtoWing
import io.github.mr3zee.artlibrary.library.v1.ItemKind as LibraryItemKind
import io.github.mr3zee.artlibrary.library.v1.Wing as LibraryWing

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
 * The wing that a friend asks for, and what the app of the friend knows. `wingsForFriends` in `library` is the only rule for which wings a friend sees.
 * This class only leaves out the ones that the friend's instance doesn't know.
 *
 * A wing that the owner closed for friends, one that the owner never opened, one that this instance doesn't have, one that the instance of the friend
 * doesn't know, and a number that no release has all have the same answer. So it doesn't tell the friend what the owner has (P-046).
 *
 * @property wing the value in the request
 * @param features the features of the friend's instance. They aren't trusted. A false list shows only what the friend can see with another release.
 */
internal class AskedWing(val wing: ProtoWing, features: List<String>) {
    private val known: List<Wing> = features.take(MAX_FEATURES).let { names -> Wing.entries.filter { it.feature == null || it.feature in names } }

    /** `null` for a wing that the friend's instance or this release doesn't know. */
    val knownWing: Wing? = known.find { it.toProto() == wing }

    /** What `library` gets. For [LibraryWing.UNSPECIFIED], it has the answer of a wing that the owner doesn't share. */
    val ofLibrary: LibraryWing = knownWing?.toLibrary() ?: LibraryWing.UNSPECIFIED

    /** An item of another kind is absent. The kinds of a wing come with its feature. */
    val knownKinds: List<LibraryItemKind> = ItemKind.entries.filter { wingOf(it) in known }.map { it.toLibrary() }

    /**
     * The wings that the friend sees, in the order of the rooms.
     *
     * @param shared the wings that the owner shares, from `library`
     */
    fun shownWings(shared: List<LibraryWing>): List<ProtoWing> = shared.mapNotNull { wing -> known.find { it.toLibrary() == wing }?.toProto() }

    // For the answer of another instance, which can be hostile.

    fun knows(shown: ProtoWing): Boolean = known.any { it.toProto() == shown }

    /** The [wing] has items of the [kind]. */
    fun has(kind: ItemKind): Boolean = wingOf(kind) == knownWing
}

private fun Wing.toLibrary(): LibraryWing = when (this) {
    Wing.BOOKS -> LibraryWing.BOOKS
    Wing.VIDEO -> LibraryWing.VIDEO
    Wing.GAMES -> LibraryWing.GAMES
}

/** The wing of an item of `library`, or `null` for a kind that this release doesn't know. */
internal fun wingOf(kind: LibraryItemKind): Wing? = ItemKind.entries.find { it.toLibrary() == kind }?.let(::wingOf)

private fun ItemKind.toLibrary(): LibraryItemKind = when (this) {
    ItemKind.BOOK -> LibraryItemKind.BOOK
    ItemKind.FILM -> LibraryItemKind.FILM
    ItemKind.SERIES -> LibraryItemKind.SERIES
    ItemKind.GAME -> LibraryItemKind.GAME
}
