package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.cropsOf
import io.github.mr3zee.artlibrary.api.library.toDomain
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.items.SeasonCan
import io.github.mr3zee.artlibrary.client.items.SeriesCase
import io.github.mr3zee.artlibrary.client.items.casesWith
import io.github.mr3zee.artlibrary.client.items.media
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BookLook
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.CoverCrops
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.ShelfBook
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.shelfRating
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlin.time.Instant

/**
 * A book, or a film can, as the room shows it.
 *
 * @property edition `null` when the catalog doesn't have the edition. The room shows a plain book. Always `null` for a film.
 * @property media the copies of a film that the user owns. Always empty for a book.
 * @property record the film or the series, or `null` when the catalog doesn't have it. Always `null` for a book.
 * @property ribbon `null` for a book on the cart
 * @property reads the lines of the complete work. A line of one season isn't here, so it doesn't count for [shelfRating] and [latestRead].
 * @property crossedOut the crossed-out reads in the order of the card, then the crossed-out lines "Not finished". Always empty in the room of a friend.
 * @property isHidden no friend sees the book. Always false in the room of a friend.
 * @property position on a shelf. On the cart and in the crate, the item stands, and it keeps this position for the next shelf.
 * @property stackId see [LibraryItem.stackId]
 * @property cases the travel cases of a series, at least one. Empty for everything else.
 * @property caseNumber the case that this face shows, from 0. The [look] is the one of this case.
 * @property crops the parts of the [cover] that the user chose, or `null`
 * @property isFolded this one case has all cans of the series, and its leather is folded to a smaller width, see [folded]
 */
data class BookFace(
    val itemId: String,
    val edition: BookEdition?,
    val look: BookLook,
    val ribbon: Ribbon?,
    val format: BookFormat?,
    val reads: List<Experience>,
    val opinion: Opinion? = null,
    val isHidden: Boolean = false,
    val crossedOut: List<CrossedOutLine> = emptyList(),
    val record: MediaRecord? = null,
    val kind: ItemKind = ItemKind.BOOK,
    val media: List<VideoMedium> = emptyList(),
    val position: ItemPosition = ItemPosition.STANDING,
    val stackId: String? = null,
    val cases: List<SeriesCase> = emptyList(),
    val caseNumber: Int = 0,
    val isFolded: Boolean = false,
    val crops: CoverCrops? = null,
) {
    /** The other cases of a long series. They stand after this one on a shelf. */
    val furtherCases: List<BookFace> by lazy {
        if (isFolded || caseNumber > 0) emptyList()
        else cases.drop(1).mapIndexed { index, case -> copy(caseNumber = index + 1, look = look.withCans(case.cans.size)) }
    }

    /** The item on the cart and in the crate: the same object, except for a series with many seasons. */
    val folded: BookFace by lazy {
        if (cases.sumOf { it.cans.size } <= MOST_CANS_FOLDED) this else copy(isFolded = true, look = look.withCans(MOST_CANS_FOLDED))
    }

    /** The cans in this case. Empty for everything that isn't a series. */
    val cans: List<SeasonCan> get() = if (isFolded) cases.flatMap { it.cans } else cases.getOrNull(caseNumber)?.cans.orEmpty()

    /** A film can or the cans of a series, and not a book. */
    val isCan: Boolean get() = kind.isInCan
    val title: String get() = edition?.title ?: record?.title ?: "Unknown book"

    /** The directors of a film, and the creators of a series. */
    val authors: List<String>
        get() = when (val details = record?.details) {
            is RecordDetails.Film -> details.directors
            is RecordDetails.Series -> details.creators
            is RecordDetails.Game -> details.developers
            null -> edition?.authors.orEmpty()
        }
    val cover: RecordCover? get() = edition?.cover ?: record?.cover

    /** `null` for an unknown length, and for everything that isn't a film. */
    val runtimeMinutes: Int? get() = (record?.details as? RecordDetails.Film)?.runtimeMinutes

    /** A can stands straight in its groove. */
    val canLean: Boolean get() = !isCan
    val latestRead: Experience? get() = reads.firstOrNull()

    /** The rating on the sticker, or `null` for a book without a sticker. */
    val shelfRating: Rating? get() = shelfRating(reads.map { it.rating }, opinion?.rating)
}

/** The bookmark that shows the status. */
sealed interface Ribbon {
    data class BuiltIn(val status: BuiltInStatus) : Ribbon
    data class Custom(val name: String, val color: RgbColor) : Ribbon
}

/** The faces of one library. It computes only the faces of the items that changed since the last library. */
internal class BookFaces private constructor(
    private val shape: BookcaseShape,
    private val library: Library?,
    private val items: Map<String, LibraryItem>,
    private val faces: Map<String, BookFace>,
) {
    constructor(shape: BookcaseShape) : this(shape, null, emptyMap(), emptyMap())

    operator fun get(itemId: String): BookFace? = faces[itemId]

    /** The faces of the books in the crate. The other books don't have a face then. */
    fun updateCrate(next: Library?): BookFaces = update(next?.run { copy(items = crate.map { it.item }) })

    fun update(next: Library?): BookFaces {
        if (next == null) return BookFaces(shape)
        if (next === library) return this
        val editions = next.editions.associateBy { it.id }
        val records = next.records.associateBy { it.id }
        val statuses = next.customStatuses.associateBy { it.id }
        val isSameContext = next.customStatuses == library?.customStatuses
        val nextFaces = next.items.associate { item ->
            val edition = editions[item.recordId]
            val record = records[item.recordId]
            val face = faces[item.id]?.takeIf { isSameContext && items[item.id] === item && it.edition == edition && it.record == record }
            item.id to (face ?: item.toFace(edition, record, statuses, shape))
        }
        return BookFaces(shape, next, next.items.associateBy { it.id }, nextFaces)
    }
}

internal fun Library.bookFace(itemId: String, shape: BookcaseShape): BookFace? = item(itemId)?.let { bookFace(it, shape) }

internal fun Library.bookFace(item: LibraryItem, shape: BookcaseShape): BookFace =
    item.toFace(editions.find { it.id == item.recordId }, records.find { it.id == item.recordId }, customStatuses.associateBy { it.id }, shape)

/** The face of a book that isn't in the library yet. It looks the same after the user puts it on a shelf. */
internal fun BookEdition.newBookFace(shape: BookcaseShape) =
    BookFace(itemId = id, edition = this, look = lookOf(this, id, shape), ribbon = null, format = null, reads = emptyList())

/** The face of a film or of a series that isn't in the library yet. It looks the same after the user puts it on a shelf. */
internal fun MediaRecord.newBookFace(kind: ItemKind, shape: BookcaseShape): BookFace =
    LibraryItem(id, kind, recordId = id, place = ItemPlace.Cart, addedAt = Instant.DISTANT_PAST).toFace(edition = null, this, emptyMap(), shape)

private fun lookOf(edition: BookEdition?, editionId: String, shape: BookcaseShape) = BookLook.of(
    thicknessMm = edition?.thicknessMm,
    pageCount = edition?.pageCount,
    heightMm = edition?.heightMm,
    dominantColors = edition?.cover?.dominantColors.orEmpty().mapNotNull { RgbColor.parse(it).valueOrNull() },
    seed = editionId,
    widthMm = edition?.widthMm,
).onABoard(shape)

private fun LibraryItem.toFace(edition: BookEdition?, record: MediaRecord?, statuses: Map<String, CustomStatus>, shape: BookcaseShape): BookFace {
    val cases = if (kind == ItemKind.SERIES) casesWith(record) else emptyList()
    val look = when (kind) {
        ItemKind.FILM -> canLook(record, recordId)
        ItemKind.SERIES -> caseLook(record, recordId, cases.first().cans.size)
        else -> lookOf(edition, recordId, shape)
    }
    return toFace(edition, record, statuses, look, cases)
}

private fun LibraryItem.toFace(edition: BookEdition?, record: MediaRecord?, statuses: Map<String, CustomStatus>, look: BookLook, cases: List<SeriesCase>) = BookFace(
    itemId = id,
    edition = edition,
    look = look,
    ribbon = when (val status = status) {
        null -> null
        is StatusRef.BuiltIn -> Ribbon.BuiltIn(status.status)
        is StatusRef.Custom -> statuses[status.statusId]?.let { custom ->
            RgbColor.parse(custom.color).valueOrNull()?.let { Ribbon.Custom(custom.name, it) }
        }
    },
    format = format,
    reads = readsOf(season = null),
    opinion = opinion,
    isHidden = hidden,
    crossedOut = crossedOut.filter { it.kind != CrossedOutKind.NOTES && it.season == null },
    record = record,
    kind = kind,
    media = media,
    // A new season can make a case too long for its position.
    position = position.takeIf { it.isPossibleFor(cases) } ?: ItemPosition.STANDING,
    stackId = stackId.takeIf { cases.isEmpty() },
    cases = cases,
    crops = cropsOf(record?.cover)?.toDomain(),
)

internal val LibraryItem.position: ItemPosition
    get() = if (faceOut) ItemPosition.FACE_OUT else if (stackId != null) ItemPosition.LYING else ItemPosition.STANDING

internal val ItemKind.isInCan: Boolean get() = this == ItemKind.FILM || this == ItemKind.SERIES

/** Only the owner sees them, so [BookFace] doesn't have them. The last crossed-out one is first. */
internal val LibraryItem.crossedOutNotes: List<CrossedOutLine> get() = crossedOut.filter { it.kind == CrossedOutKind.NOTES }

/** A very tall book is a little lower than it is, so it fits on the boards. */
internal fun BookLook.onABoard(shape: BookcaseShape): BookLook = copy(heightMm = heightMm.coerceAtMost(shape.tallestBookMm))

internal val Experience.rating: Rating? get() = ratingQuarters?.let { Rating.ofQuarters(it).valueOrNull() }

internal val Opinion.rating: Rating? get() = ratingQuarters?.let { Rating.ofQuarters(it).valueOrNull() }

internal val Experience.partialDate: PartialDate? get() = date?.let { PartialDate.parse(it).valueOrNull() }

internal val CrossedOutLine.partialDate: PartialDate? get() = date?.let { PartialDate.parse(it).valueOrNull() }

internal fun BookFace.toShelfBook() = ShelfBook(
    itemId = itemId,
    title = title,
    authors = authors,
    latestReadDate = latestRead?.partialDate,
    shelfRating = shelfRating,
    spineColor = look.spineColor,
)
