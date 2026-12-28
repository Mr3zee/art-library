package io.github.mr3zee.artlibrary.domain

/** The names are part of the HTTP API. */
enum class VideoMedium { VHS, DVD, BLU_RAY, UHD_BLU_RAY, DIGITAL }

/** A copy that the user owns. In the room it is a stamp on the card. It has no shop and no day of purchase (P-162). */
sealed interface Holding {
    /** Of a film or of a series. */
    data class Video(val medium: VideoMedium) : Holding

    data class Game(val copy: GameCopy) : Holding
}

/** @property store only for [GamePlatform.PC] */
data class GameCopy(val edition: GameEdition, val store: GameStore? = null)

/**
 * All copies of an item.
 *
 * @property edition the edition of a game whose case is on the shelf: it gives the spine its size, its color, and its code. Always `null` for
 * the other kinds. `null` for a game: the user didn't choose it yet.
 * @property holdings the copies of a film or of a series, and the ones of a game beside [edition], in the order of the stamps
 */
data class Copies(val edition: GameCopy? = null, val holdings: List<Holding> = emptyList())

/** Trims the texts of an own platform. The same copy twice is a problem, because one stamp says it already. */
fun validateCopies(copies: Copies): Validation<Copies> = checked {
    count(ValueName.COPIES, copies.holdings, ExperienceLimits.MAX_HOLDINGS)
    val edition = copies.edition?.let { copy(it) }
    val holdings = copies.holdings.map { holding ->
        when (holding) {
            is Holding.Video -> holding
            is Holding.Game -> Holding.Game(copy(holding.copy))
        }
    }
    noDuplicate(ValueName.COPIES, holdings + listOfNotNull(edition?.let(Holding::Game))) { it.key() }
    Copies(edition, holdings)
}

fun validateGameCopy(copy: GameCopy): Validation<GameCopy> = checked { copy(copy) }

/** True when an item of the [kind] can have these copies. */
fun Copies.suit(kind: ItemKind): Boolean = (edition == null || ItemFact.EDITION.isOf(kind)) && holdings.all {
    when (it) {
        is Holding.Video -> kind == ItemKind.FILM || kind == ItemKind.SERIES
        is Holding.Game -> kind == ItemKind.GAME
    }
}

private fun RecordCheck.copy(copy: GameCopy): GameCopy {
    if (copy.store != null && copy.edition.platform != GamePlatform.PC) stop(ValidationError.WRONG_FORMAT, ValueName.STORE)
    return copy.copy(edition = copy.edition.copy(ownPlatform = ownPlatform(copy.edition)))
}

/** The name of an own platform doesn't count: its code names it. */
private fun Holding.key(): Any = when (this) {
    is Holding.Video -> medium
    is Holding.Game -> listOf(copy.edition.platform, copy.edition.case, copy.edition.ownPlatform?.code, copy.store)
}
