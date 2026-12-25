package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.client.Problem

/**
 * The things of one kind that the user removed and that wait without a time limit: the labels on the ring, or the cut ribbons of the ribbon card.
 *
 * @property things the oldest one first
 * @property isFull the next thing of this kind has no space, so the user must throw one away first
 * @property looseId the thing after the first step of throwing it away, or `null`. The room shows what will be lost. There is no time limit.
 * @property tearingId the server has the call to delete this thing and didn't answer yet
 * @property lastTorn the last thing that the server deleted, or `null`
 */
data class KeptThingsState(
    val things: List<KeptThing> = emptyList(),
    val isFull: Boolean = false,
    val looseId: String? = null,
    val tearingId: String? = null,
    val lastTorn: TornThing? = null,
    val notice: KeptNotice? = null,
)

/**
 * @property id the shelf or the status has this ID when it comes back
 * @property color `#rrggbb` for a status, or `null` for a shelf
 * @property bookCount the books that come back with it
 * @property isSaved false: the server didn't answer yet, so the user can't do anything with it
 */
data class KeptThing(val id: String, val name: String, val color: String?, val bookCount: Int, val isSaved: Boolean)

/** @property number is different for each thing */
data class TornThing(val id: String, val number: Int)

/** Something that the ring or the ribbon card tells the user. */
sealed interface KeptNotice {
    /** The user saw other things than the server has, so nothing changed. The state has the things of now. */
    data object ChangedElsewhere : KeptNotice

    /** The library has the maximum number of own statuses, so a cut one can't come back. */
    data object NoSpaceForReturn : KeptNotice

    /** @property canTryAgain [KeptThingsViewModel.tryAgain] can bring the thing back now */
    data class NotSaved(val problem: Problem, val canTryAgain: Boolean) : KeptNotice
}
