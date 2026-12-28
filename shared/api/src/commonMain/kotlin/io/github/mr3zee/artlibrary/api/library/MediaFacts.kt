package io.github.mr3zee.artlibrary.api.library

import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.toApi
import io.github.mr3zee.artlibrary.api.records.toDomain
import io.github.mr3zee.artlibrary.domain.CoverCrop as DomainCrop
import io.github.mr3zee.artlibrary.domain.CoverCrops as DomainCrops
import io.github.mr3zee.artlibrary.domain.FrontCrop as DomainFrontCrop
import io.github.mr3zee.artlibrary.domain.Copies as DomainCopies
import io.github.mr3zee.artlibrary.domain.ExperienceLimits
import io.github.mr3zee.artlibrary.domain.GameCopy as DomainGameCopy
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.Holding as DomainHolding
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.totalMinutes
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * What the card in the can of one season has beside its lines. The lines are in [LibraryItem.reads], with [Experience.season].
 *
 * @property season 0 is the specials
 * @property episodes how many episodes the user saw. The user punches them in their order, so a number is enough.
 * @property opinion the rating and the review of a season that isn't finished: "Not finished"
 */
@Serializable
data class SeasonProgress(val season: Int, val episodes: Int = 0, val opinion: Opinion? = null, val privateNotes: String? = null)

/**
 * A copy of a game.
 *
 * @property store only for [GamePlatform.PC]: the store that runs the game. It doesn't say where the user bought it.
 */
@Serializable
data class GameCopy(val edition: GameEdition, val store: GameStore? = null)

/** One stamp on the card: a copy that the user owns. It has no shop and no day of purchase. */
@Serializable
sealed interface Holding {
    /** Of a film or of a series. */
    @Serializable
    @SerialName("VIDEO")
    data class Video(val medium: VideoMedium) : Holding

    @Serializable
    @SerialName("GAME")
    data class Game(val copy: GameCopy) : Holding
}

/**
 * The part of the cover that an item shows. The width follows from the shape of the item. The unit is 1/10,000 of the cover.
 *
 * @property left the left edge, as a part of the width
 * @property top the upper edge, as a part of the height
 * @property height as a part of the height
 */
@Serializable
data class CoverCrop(val left: Int, val top: Int, val height: Int)

/** The part on the front of a standing case, as [DomainFrontCrop]: its middle and its size. */
@Serializable
data class FrontCrop(val middleX: Int, val middleY: Int, val size: Int)

/**
 * The parts of one picture that an item shows. `null`: the user chose no part for this place.
 *
 * @property coverKey [RecordCover.key] of the picture. Use [LibraryItem.cropsOf]: the parts of an old picture are wrong for a new one.
 * @property standing on the spine of a standing item
 * @property lying on the spine of a lying item
 * @property poster only for a film and a series: on the lid of the can
 * @property front only for a series: on the front of a standing case. `null`: the front follows [poster].
 */
@Serializable
data class CoverCrops(
    val coverKey: String,
    val standing: CoverCrop? = null,
    val lying: CoverCrop? = null,
    val poster: CoverCrop? = null,
    val front: FrontCrop? = null,
)

/**
 * All copies of an item.
 *
 * @property edition only for a game: the copy whose case is on the shelf. `null`: the user didn't choose it yet.
 * @property holdings the copies of a film or of a series, and the ones of a game beside [edition], in the order of the stamps
 */
@Serializable
data class Copies(val edition: GameCopy? = null, val holdings: List<Holding> = emptyList())

/**
 * The body of `PUT /api/v1/library/items/{itemId}/copies`. The two parts change together, so a stamp and the case on the shelf can change places.
 *
 * @property copies at most [ExperienceLimits.MAX_HOLDINGS] stamps, and no copy twice
 * @property shown the copies that the user saw before the change
 */
@Serializable
data class SetCopiesRequest(val copies: Copies, val shown: Copies)

/**
 * The body of `PUT /api/v1/library/items/{itemId}/seasons/{season}/episodes`.
 *
 * @property episodes the new number of episodes. A smaller number takes punches back, and 0 starts the season again.
 * @property shown the number that the user saw before the change
 */
@Serializable
data class SetEpisodesRequest(val episodes: Int, val shown: Int)

/**
 * The body of `PUT /api/v1/library/items/{itemId}/total-minutes`.
 *
 * @property minutes `null`: the total is the sum of the plays again. The property has no default, so a body without it is an error.
 * @property shown the own total that the user saw before the change
 */
@Serializable
data class SetTotalMinutesRequest(val minutes: Int?, val shown: Int? = null)

/**
 * The body of `PUT /api/v1/library/items/{itemId}/cover-crops`.
 *
 * @property crops replaces all parts, and has at least one. `null` deletes them. The property has no default, so a body without it is an error.
 */
@Serializable
data class SetCoverCropsRequest(val crops: CoverCrops?)

/** The time on the card of a game: the own total, or else the sum of the plays. `null` when nobody wrote a time. */
val LibraryItem.shownMinutes: Long? get() = totalMinutes(ownTotalMinutes, reads.map { it.minutes })

val LibraryItem.copies: Copies get() = Copies(edition, holdings)

/** The parts of the picture that the record has now. `null`: the user chose none, or chose them for another picture. */
fun LibraryItem.cropsOf(cover: RecordCover?): CoverCrops? = coverCrops?.takeIf { it.coverKey == cover?.key }

fun GameCopy.toDomain() = DomainGameCopy(edition.toDomain(), store)

fun DomainGameCopy.toApi() = GameCopy(edition.toApi(), store)

fun Copies.toDomain() = DomainCopies(edition?.toDomain(), holdings.map { holding ->
    when (holding) {
        is Holding.Video -> DomainHolding.Video(holding.medium)
        is Holding.Game -> DomainHolding.Game(holding.copy.toDomain())
    }
})

fun DomainCopies.toApi() = Copies(edition?.toApi(), holdings.map { holding ->
    when (holding) {
        is DomainHolding.Video -> Holding.Video(holding.medium)
        is DomainHolding.Game -> Holding.Game(holding.copy.toApi())
    }
})

fun CoverCrop.toDomain() = DomainCrop(left, top, height)

fun DomainCrop.toApi() = CoverCrop(left, top, height)

fun FrontCrop.toDomain() = DomainFrontCrop(middleX, middleY, size)

fun DomainFrontCrop.toApi() = FrontCrop(middleX, middleY, size)

fun CoverCrops.toDomain() = DomainCrops(coverKey, standing?.toDomain(), lying?.toDomain(), poster?.toDomain(), front?.toDomain())

fun DomainCrops.toApi() = CoverCrops(coverKey, standing?.toApi(), lying?.toApi(), poster?.toApi(), front?.toApi())
