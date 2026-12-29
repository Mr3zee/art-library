package io.github.mr3zee.artlibrary.client.library

/**
 * The deck of the porter's trolley, from its left end.
 *
 * @property spacesMm the width of the space for each bundle
 * @property bundleSize the most books that one string holds
 * @property airMm the part of each space that stays free, because the books of a bundle have a little air between them
 */
data class TrolleyShape(val spacesMm: List<Int> = listOf(178, 206), val bundleSize: Int = 7, val airMm: Int = 2)

/** One load of the trolley. @property bundles in the order of the spaces, from left to right. [planTrips] makes no empty one. */
data class Trip(val bundles: List<List<BookFace>>) {
    val books: List<BookFace> get() = bundles.flatten()
}

/**
 * Puts the books on the trolley in the order of the list, and no book is left out. A thick book can close its bundle early, so thick books need more
 * trips. A book that is wider than a space gets the space alone.
 */
internal fun planTrips(books: List<BookFace>, shape: TrolleyShape = TrolleyShape()): List<Trip> {
    val bundles = mutableListOf<List<BookFace>>()
    var bundle = mutableListOf<BookFace>()
    var freeMm = shape.spacesMm.first() - shape.airMm
    for (book in books) {
        val widthMm = book.folded.widthMm(ItemPosition.STANDING)
        if (bundle.isNotEmpty() && (bundle.size == shape.bundleSize || widthMm > freeMm)) {
            bundles += bundle
            bundle = mutableListOf()
            freeMm = shape.spacesMm[bundles.size % shape.spacesMm.size] - shape.airMm
        }
        bundle += book
        freeMm -= widthMm
    }
    if (bundle.isNotEmpty()) bundles += bundle
    return bundles.chunked(shape.spacesMm.size).map(::Trip)
}
