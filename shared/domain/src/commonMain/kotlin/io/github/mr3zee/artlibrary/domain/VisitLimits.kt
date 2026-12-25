package io.github.mr3zee.artlibrary.domain

/**
 * The own limits of a visitor for all pages of one visit together. The other instance can be hostile and send pages without an end. The
 * `federation` service and the client use the same limits.
 *
 * The size of a visit is the number of characters in all texts of its items, plus [ITEM_SIZE] and [READ_SIZE].
 */
object VisitLimits {
    /** For the object of an item, without its texts. */
    const val ITEM_SIZE = 100

    /** For the object of a read or an opinion, without its texts. */
    const val READ_SIZE = 50

    /** Far above a real library. The browser needs at most 2 bytes for each character. */
    const val BASE_SIZE = 64_000_000L

    /** For each item that the first page announces. */
    const val SIZE_PER_ITEM = 200L

    /** These pages can have any size, for example before and after a book with many long reviews. */
    const val FREE_PAGES = 16

    /**
     * An honest instance fills its pages: 500 items have at least 50,000, texts of 384 KiB have at least about 130,000, and many small values that
     * need 10 MiB at the reader have more than 500,000. Only a page before a large item is smaller, and the next one is then full.
     */
    const val AVERAGE_PAGE_SIZE = 32_768

    /** @param itemCount the number of items that the first page announces */
    fun maxSize(itemCount: Int): Long = BASE_SIZE + SIZE_PER_ITEM * itemCount

    /**
     * Tells if one more page can follow. Together with [maxSize], each visit ends.
     *
     * @param pages the number of pages before
     * @param size their size
     */
    fun allowsNextPage(pages: Int, size: Long): Boolean = pages <= FREE_PAGES + size / AVERAGE_PAGE_SIZE
}
