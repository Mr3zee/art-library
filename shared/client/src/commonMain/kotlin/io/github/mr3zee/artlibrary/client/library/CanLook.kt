package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.domain.BookLook
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.valueOrNull

/** All cans have this size, as the reels in them. */
internal const val CAN_DIAMETER_MM = 184

/** About 1.5 times as thick as a real can, so that a title on its band is readable in the room (P-172). Two lines of 11 px need the 30 mm. */
private const val SHORT_CAN_MM = 30
private const val USUAL_CAN_MM = 33
private const val LONG_CAN_MM = 40

/** The thin can of a series. */
private const val SERIES_CAN_MM = 19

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

/** The look of a film can. A series has one thin can until it has its own case. */
internal fun canLook(kind: ItemKind, record: MediaRecord?, recordId: String): BookLook = BookLook.of(
    thicknessMm = if (kind == ItemKind.SERIES) SERIES_CAN_MM else canThickness((record?.details as? RecordDetails.Film)?.runtimeMinutes),
    pageCount = null,
    heightMm = CAN_DIAMETER_MM,
    dominantColors = record?.cover?.dominantColors.orEmpty().mapNotNull { RgbColor.parse(it).valueOrNull() },
    seed = recordId,
    widthMm = CAN_DIAMETER_MM,
)
