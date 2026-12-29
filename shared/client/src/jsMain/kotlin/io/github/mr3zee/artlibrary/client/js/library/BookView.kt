@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.library

import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.client.items.SPECIALS
import io.github.mr3zee.artlibrary.client.items.SeasonCan
import io.github.mr3zee.artlibrary.client.items.SeasonState
import io.github.mr3zee.artlibrary.client.items.nameOf
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.items.SeasonCanView
import io.github.mr3zee.artlibrary.client.library.BookFace
import io.github.mr3zee.artlibrary.client.library.Ribbon
import io.github.mr3zee.artlibrary.client.library.depthMm
import io.github.mr3zee.artlibrary.client.library.isUnsaved
import io.github.mr3zee.artlibrary.client.library.rating
import io.github.mr3zee.artlibrary.domain.CoverPart
import io.github.mr3zee.artlibrary.domain.LID_LABEL_RATIO
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.frontOn
import io.github.mr3zee.artlibrary.domain.partFor
import io.github.mr3zee.artlibrary.domain.valueOrNull

/**
 * A book, a film can, or a travel case of a series. The lengths are in millimeters and the colors are `#rrggbb`.
 *
 * @property itemId different for each object of the room. The further cases of a long series have an own ID, and [ownerId] is the ID of the series.
 * @property ownerId the ID for all actions with the item
 * @property caseNumber which case of a series it is, from 0. 0 for everything else.
 * @property case what the travel case of a series shows, or `null` for everything else
 * @property isPlaceholder the catalog doesn't have the edition of the book, or the film
 * @property authors the directors of a film
 * @property originalTitle the title of a film or a series in its own language, or `null` when it is the [title]
 * @property year the year of a film, or `null`. A book has [publishDate].
 * @property runtimeMinutes the length of a film, or `null`
 * @property coverUrl the large image of the cover. [smallCoverUrl] and [mediumCoverUrl] have the smaller ones. All three
 * are `null` for a book without a cover.
 * @property posterPart the part of the cover on the lid of a can, or `null` for the part that the room chooses
 * @property binding `CLOTH`, `PAPER`, or `LEATHER`
 * @property ornament `NONE`, `RULES`, `DOUBLE_RULES`, `PANEL`, or `RAISED_BANDS`
 * @property typeface `OLD_STYLE`, `MODERN`, `CONDENSED`, or `GEOMETRIC`
 * @property variation from 0 to 9999, for the small differences between two books
 * @property depthMm how deep it goes into the shelf when it stands. The front cover can be a little wider, see [widthMm].
 * @property kind `BOOK`, `FILM`, `SERIES`, or `GAME`
 * @property isInCan it is a film can or a series, and not a book
 * @property media the copies of a film that the user owns, see `OpenFilmView.media`
 * @property ribbon the status, or `null` for a book on the cart
 * @property format `PAPER`, `EBOOK`, `AUDIOBOOK`, or `null`
 * @property reads newest first
 * @property opinion the line "Not finished" of the card, or `null`
 * @property crossedOut the crossed-out reads in the order of the card, then the crossed-out lines "Not finished". Always empty for the book of a friend.
 * @property isHidden no friend sees the book. Always `false` for the book of a friend.
 * @property isManual somebody wrote the edition or the record by hand. For an item in the own library, it is the user, and the catalog of the room
 * corrects it.
 * @property shelfRating the rating on the sticker, or `null` for a book without a sticker. Don't take it from [reads].
 */
@JsExport
class BookView internal constructor(internal val face: BookFace) {
    val itemId: String = face.viewId
    val ownerId: String = face.itemId
    val caseNumber: Int = face.caseNumber
    val case: TravelCaseView? = if (face.cases.isEmpty()) null else TravelCaseView(face)
    val isPlaceholder: Boolean = face.edition == null && face.record == null
    val title: String = face.title
    val subtitle: String? = face.edition?.subtitle
    val originalTitle: String? = face.record?.originalTitle?.takeIf { it != face.title }
    val authors: Array<String> = face.authors.toTypedArray()
    val publisher: String? = face.edition?.publisher
    val publishDate: String? = face.edition?.publishDate
    val pageCount: Int? = face.edition?.pageCount
    val year: Int? = face.record?.year
    val runtimeMinutes: Int? = face.runtimeMinutes
    val coverUrl: String? = face.cover?.coverUrl
    val smallCoverUrl: String? = face.cover?.smallUrl
    val mediumCoverUrl: String? = face.cover?.mediumUrl
    val posterPart: PicturePartView? = face.cover?.let { cover -> face.crops?.poster?.partFor(cover.ratio, LID_LABEL_RATIO)?.let(::PicturePartView) }
    val thicknessMm: Int = face.look.thicknessMm
    val heightMm: Int = face.look.heightMm
    val widthMm: Int = face.look.widthMm
    val depthMm: Int = face.depthMm
    val spineColor: String = face.look.spineColor.toString()
    val textColor: String = face.look.textColor.toString()
    val binding: String = face.look.binding.name
    val ornament: String = face.look.ornament.name
    val typeface: String = face.look.typeface.name
    val authorFirst: Boolean = face.look.authorFirst
    val variation: Int = face.look.variation
    val kind: String = face.kind.name
    val isInCan: Boolean = face.isCan
    val media: Array<String> = face.media.map { it.name }.toTypedArray()
    val ribbon: RibbonView? = face.ribbon?.let(::RibbonView)
    val format: String? = face.format?.name
    val reads: Array<ReadView> = face.reads.map(::ReadView).toTypedArray()
    val opinion: OpinionView? = face.opinion?.let(::OpinionView)
    val crossedOut: Array<CrossedOutLineView> = face.crossedOut.map(::CrossedOutLineView).toTypedArray()
    val isHidden: Boolean = face.isHidden
    val isManual: Boolean = face.edition?.source == BookSource.MANUAL || face.record?.manual == true
    val shelfRating: RatingView? = face.shelfRating?.let(::RatingView)

    /**
     * The part of the cover on the front of a standing case, or `null` for the part that the room chooses.
     *
     * @param frontRatio the width of the picture on the front divided by its height
     */
    fun frontPart(frontRatio: Double): PicturePartView? =
        face.cover?.let { cover -> face.crops?.frontOn(cover.ratio)?.partFor(cover.ratio, frontRatio)?.let(::PicturePartView) }
}

/** A rectangle of a picture. All numbers are shares of the picture, and [top] counts from its upper edge. */
@JsExport
class PicturePartView internal constructor(part: CoverPart) {
    val left: Double = part.left
    val top: Double = part.top
    val width: Double = part.width
    val height: Double = part.height
}

private val RecordCover.ratio: Double get() = width.toDouble() / height

/** The first case has the ID of the item. */
internal val BookFace.viewId: String get() = if (caseNumber == 0) itemId else "$itemId/${caseNumber + 1}"

/**
 * One travel case of a series.
 *
 * @property cans the seasons in this case, with the specials at the end
 * @property count all cases of the series
 * @property seasons all seasons of the series without the specials. 0 when nobody wrote a season.
 * @property seen the seasons that the user finished, without the specials
 * @property firstSeason the first and the last season in this case. `null` in a case without a season with a number.
 * @property isFolded the case has all cans of the series, and it is less wide than they need: on the cart and in the crate
 */
@JsExport
class TravelCaseView internal constructor(face: BookFace) {
    val cans: Array<SeasonCanView> = face.cans.map(::SeasonCanView).toTypedArray()
    val count: Int = if (face.isFolded) 1 else face.cases.size
    val seasons: Int = face.seasons.size
    val seen: Int = face.seasons.count { it.state == SeasonState.FINISHED }
    val firstSeason: Int? = if (face.isFolded) face.seasons.firstOrNull()?.number else face.cases[face.caseNumber].firstSeason
    val lastSeason: Int? = if (face.isFolded) face.seasons.lastOrNull()?.number else face.cases[face.caseNumber].lastSeason
    val isFolded: Boolean = face.isFolded
}

private val BookFace.seasons: List<SeasonCan> get() = cases.flatMap { it.cans }.filter { it.number != null && it.number != SPECIALS }

/**
 * @property status the name of the built-in status, or `null` for a status of the user
 * @property name the name of the status of the user, or `null` for a built-in status
 * @property color the color of the status of the user, or `null` for a built-in status
 */
@JsExport
class RibbonView internal constructor(ribbon: Ribbon) {
    val status: String? = (ribbon as? Ribbon.BuiltIn)?.status?.name
    val name: String? = (ribbon as? Ribbon.Custom)?.name
    val color: String? = (ribbon as? Ribbon.Custom)?.color?.toString()
}

/**
 * @property date `2015`, `2015-03`, or `2015-03-14`, or `null` for a read without a date
 * @property venue where the user saw the film, in words, or `null`. Always `null` for a book.
 * @property isSaving the server doesn't have the read yet, so the user can't change or remove it
 */
@JsExport
class ReadView internal constructor(read: Experience) {
    val id: String = read.id
    val date: String? = read.date
    val rating: RatingView? = read.rating?.let(::RatingView)
    val review: String? = read.review
    val venue: MessageView? = read.venue?.let(::nameOf)?.let(::MessageView)
    val isSaving: Boolean = isUnsaved(read.id)
}

/** The rating and the review of a book that the user didn't finish. At least one of them isn't `null`. */
@JsExport
class OpinionView internal constructor(opinion: Opinion) {
    val rating: RatingView? = opinion.rating?.let(::RatingView)
    val review: String? = opinion.review
}

/**
 * See `CrossedOutLine` in `shared/api`.
 *
 * @property kind `READ`, `OPINION`, or `NOTES`
 * @property venue see [ReadView.venue]
 * @property readsAbove the number of [BookView.reads] above this line on the card
 * @property isSaving the server doesn't have the line yet, so it has no way back for a moment
 */
@JsExport
class CrossedOutLineView internal constructor(line: CrossedOutLine) {
    val id: String = line.id
    val kind: String = line.kind.name
    val date: String? = line.date
    val rating: RatingView? = line.ratingQuarters?.let { Rating.ofQuarters(it).valueOrNull() }?.let(::RatingView)
    val text: String? = line.text
    val venue: MessageView? = line.venue?.let(::nameOf)?.let(::MessageView)
    val readsAbove: Int = line.readsAbove
    val isSaving: Boolean = isUnsaved(line.id)
}

/**
 * @property quarters 4 to 40: the rating times 4
 * @property text the rating for the user, for example `8` or `8.75`
 */
@JsExport
class RatingView internal constructor(rating: Rating) {
    val quarters: Int = rating.quarters
    val text: String = rating.text
}
