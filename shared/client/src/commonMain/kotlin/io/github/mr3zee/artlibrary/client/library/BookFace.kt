package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BookLook
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.ShelfBook
import io.github.mr3zee.artlibrary.domain.shelfRating
import io.github.mr3zee.artlibrary.domain.valueOrNull

/**
 * A book as the room shows it.
 *
 * @property edition `null` when the catalog doesn't have the edition. The room shows a plain book.
 * @property ribbon `null` for a book on the cart
 * @property crossedOut the crossed-out reads in the order of the card, then the crossed-out lines "Not finished". Always empty in the room of a friend.
 * @property isHidden no friend sees the book. Always false in the room of a friend.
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
) {
    val title: String get() = edition?.title ?: "Unknown book"
    val authors: List<String> get() = edition?.authors.orEmpty()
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
        val statuses = next.customStatuses.associateBy { it.id }
        val isSameContext = next.customStatuses == library?.customStatuses
        val nextFaces = next.items.associate { item ->
            val edition = editions[item.recordId]
            val face = faces[item.id]?.takeIf { isSameContext && items[item.id] === item && it.edition == edition }
            item.id to (face ?: item.toFace(edition, statuses, shape))
        }
        return BookFaces(shape, next, next.items.associateBy { it.id }, nextFaces)
    }
}

internal fun Library.bookFace(itemId: String, shape: BookcaseShape): BookFace? = item(itemId)?.let { bookFace(it, shape) }

internal fun Library.bookFace(item: LibraryItem, shape: BookcaseShape): BookFace =
    item.toFace(editions.find { it.id == item.recordId }, customStatuses.associateBy { it.id }, shape)

/** The face of a book that isn't in the library yet. It looks the same after the user puts it on a shelf. */
internal fun BookEdition.newBookFace(shape: BookcaseShape) =
    BookFace(itemId = id, edition = this, look = lookOf(this, id, shape), ribbon = null, format = null, reads = emptyList())

private fun lookOf(edition: BookEdition?, editionId: String, shape: BookcaseShape) = BookLook.of(
    thicknessMm = edition?.thicknessMm,
    pageCount = edition?.pageCount,
    heightMm = edition?.heightMm,
    dominantColors = edition?.cover?.dominantColors.orEmpty().mapNotNull { RgbColor.parse(it).valueOrNull() },
    seed = editionId,
    widthMm = edition?.widthMm,
).onABoard(shape)

private fun LibraryItem.toFace(edition: BookEdition?, statuses: Map<String, CustomStatus>, shape: BookcaseShape) = BookFace(
    itemId = id,
    edition = edition,
    look = lookOf(edition, editionId, shape),
    ribbon = when (val status = status) {
        null -> null
        is StatusRef.BuiltIn -> Ribbon.BuiltIn(status.status)
        is StatusRef.Custom -> statuses[status.statusId]?.let { custom ->
            RgbColor.parse(custom.color).valueOrNull()?.let { Ribbon.Custom(custom.name, it) }
        }
    },
    format = format,
    reads = reads,
    opinion = opinion,
    isHidden = hidden,
    crossedOut = crossedOut.filter { it.kind != CrossedOutKind.NOTES },
)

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
