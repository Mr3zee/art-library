package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.items.SeriesCase
import io.github.mr3zee.artlibrary.domain.BookLook
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlin.math.roundToInt

/** All cans have this size, as the reels in them. */
internal const val CAN_DIAMETER_MM = 184

/** About 1.5 times as thick as a real can, so that a title on its band is readable in the room (P-172). Two lines of 11 px need the 30 mm. */
private const val SHORT_CAN_MM = 30
private const val USUAL_CAN_MM = 33
private const val LONG_CAN_MM = 40

/** A film of this length or more has a usual can. */
private const val USUAL_MINUTES = 90

/** A longer film than this has a thick can. */
private const val MOST_USUAL_MINUTES = 135

/** The thickness of the can of a film. A film without a known length has the usual can. */
internal fun canThickness(minutes: Int?): Int = when {
    minutes == null -> USUAL_CAN_MM
    minutes < USUAL_MINUTES -> SHORT_CAN_MM
    minutes <= MOST_USUAL_MINUTES -> USUAL_CAN_MM
    else -> LONG_CAN_MM
}

/** The look of a film can. */
internal fun canLook(record: MediaRecord?, recordId: String): BookLook = BookLook.of(
    thicknessMm = canThickness((record?.details as? RecordDetails.Film)?.runtimeMinutes),
    pageCount = null,
    heightMm = CAN_DIAMETER_MM,
    dominantColors = record?.cover?.dominantColors.orEmpty().mapNotNull { RgbColor.parse(it).valueOrNull() },
    seed = recordId,
    widthMm = CAN_DIAMETER_MM,
)

/** The travel case of a series. The cans of its seasons have the diameter of all cans. */
internal const val CASE_HEIGHT_MM = 200

/** A board is 200 mm deep and has a back. The crate has 188 mm between its walls. */
internal const val CASE_DEPTH_MM = 186

/** With its front to the reader, a case takes this much of the depth of the board. A case with more cans is deeper than the board (MF22). */
internal const val MOST_CANS_FACE_OUT = 9

/**
 * The cart and the crate are narrower than a long case, and no side of a case is narrow enough for them. So the leather of a long case folds there,
 * and the case is as wide as one for this number of cans.
 */
internal const val MOST_CANS_FOLDED = 5

/** The look of a travel case with this number of cans. Its colors are the ones of a can with the same poster. */
internal fun caseLook(record: MediaRecord?, recordId: String, cans: Int): BookLook =
    canLook(record, recordId).copy(heightMm = CASE_HEIGHT_MM, widthMm = CASE_DEPTH_MM).withCans(cans)

internal fun BookLook.withCans(cans: Int): BookLook = copy(thicknessMm = SeriesCase.widthOf(cans).roundToInt())
