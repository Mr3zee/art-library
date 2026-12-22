package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.library.BookRead
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BookLook
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.ShelfBook
import io.github.mr3zee.artlibrary.domain.valueOrNull

/**
 * A book as the room shows it.
 *
 * @property edition `null` when the catalog doesn't have the edition. The room shows a plain book.
 * @property ribbon `null` for a book on the cart
 */
data class BookFace(
    val itemId: String,
    val edition: BookEdition?,
    val look: BookLook,
    val ribbon: Ribbon?,
    val format: BookFormat?,
    val reads: List<BookRead>,
) {
    val title: String get() = edition?.title ?: "Unknown book"
    val authors: List<String> get() = edition?.authors.orEmpty()
    val latestRead: BookRead? get() = reads.firstOrNull()
}

/** The bookmark that shows the status. */
sealed interface Ribbon {
    data class BuiltIn(val status: BuiltInStatus) : Ribbon
    data class Custom(val name: String, val color: RgbColor) : Ribbon
}

/** The faces of one library. It computes only the faces of the items that changed since the last library. */
internal class BookFaces private constructor(
    private val library: Library?,
    private val items: Map<String, LibraryItem>,
    private val faces: Map<String, BookFace>,
) {
    constructor() : this(null, emptyMap(), emptyMap())

    operator fun get(itemId: String): BookFace? = faces[itemId]

    fun update(next: Library?): BookFaces {
        if (next == null) return BookFaces()
        val editions = next.editions.associateBy { it.id }
        val statuses = next.customStatuses.associateBy { it.id }
        val isSameContext = next.customStatuses == library?.customStatuses
        val nextFaces = next.items.associate { item ->
            val edition = editions[item.editionId]
            val face = faces[item.id]?.takeIf { isSameContext && items[item.id] === item && it.edition == edition }
            item.id to (face ?: item.toFace(edition, statuses))
        }
        return BookFaces(next, next.items.associateBy { it.id }, nextFaces)
    }
}

internal fun Library.bookFace(itemId: String): BookFace? = item(itemId)?.let { item ->
    item.toFace(editions.find { it.id == item.editionId }, customStatuses.associateBy { it.id })
}

private fun LibraryItem.toFace(edition: BookEdition?, statuses: Map<String, CustomStatus>) = BookFace(
    itemId = id,
    edition = edition,
    look = BookLook.of(
        thicknessMm = edition?.thicknessMm,
        pageCount = edition?.pageCount,
        heightMm = edition?.heightMm,
        dominantColors = edition?.cover?.dominantColors.orEmpty().mapNotNull { RgbColor.parse(it).valueOrNull() },
        seed = editionId,
        widthMm = edition?.widthMm,
    ).onABoard(),
    ribbon = when (val status = status) {
        null -> null
        is StatusRef.BuiltIn -> Ribbon.BuiltIn(status.status)
        is StatusRef.Custom -> statuses[status.statusId]?.let { custom ->
            RgbColor.parse(custom.color).valueOrNull()?.let { Ribbon.Custom(custom.name, it) }
        }
    },
    format = format,
    reads = reads,
)

/** A very tall book is a little lower than it is, so it fits on the boards of [BookcaseShape]. */
internal fun BookLook.onABoard(): BookLook = copy(heightMm = heightMm.coerceAtMost(MAX_HEIGHT_MM))

private const val MAX_HEIGHT_MM = 262

internal fun BookFace.toShelfBook() = ShelfBook(
    itemId = itemId,
    title = title,
    authors = authors,
    latestReadDate = latestRead?.let { PartialDate.parse(it.date).valueOrNull() },
    latestRating = latestRead?.rating?.let { Rating.of(it).valueOrNull() },
    spineColor = look.spineColor,
)
