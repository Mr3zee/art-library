package io.github.mr3zee.artlibrary.domain

/** The facts about a book on a shelf that a [ShelfSort] uses. */
data class ShelfBook(
    val itemId: String,
    val title: String,
    /** In the order of the title page. */
    val authors: List<String>,
    /** The date of the latest read, or `null` when the item has no read with a date. */
    val latestReadDate: PartialDate?,
    /** The result of the function [shelfRating]. */
    val shelfRating: Rating?,
    val spineColor: RgbColor,
)

/**
 * The sort orders of the tidy-up action.
 *
 * A book without the value of the sort order is after all books that have it. Books with the same value
 * are in the order of [AUTHOR]. Books that are equal in everything stay in their current order.
 *
 * Texts are compared without case and without the accents of Latin letters. The name of an author starts
 * with the last word, so `Jane Austen` is before `Dan Brown`. A title starts after `The`, `A`, or `An`.
 */
enum class ShelfSort(private val comparator: Comparator<SortableBook>) {
    /** First author from A to Z, then the title. */
    AUTHOR(byAuthor),

    /** Title from A to Z. */
    TITLE(compareBy { it.title }),

    /** Latest read first. */
    DATE(compareBy(newestDateFirst) { it.book.latestReadDate }),

    /** Highest shelf rating first. */
    RATING(compareBy(nullsLast(reverseOrder())) { it.book.shelfRating }),

    /** Hue of the spine from red to pink. Gray, black, and white spines are last, from dark to light. */
    COLOR(compareBy<SortableBook, Double?>(nullsLast()) { it.hue }.thenBy { if (it.hue == null) it.luminance else 0.0 }),
    ;

    /** Returns the item IDs of [books] in the new order. */
    fun order(books: List<ShelfBook>): List<String> =
        books.map(::SortableBook).sortedWith(comparator.then(byAuthor)).map { it.book.itemId }
}

internal class SortableBook(val book: ShelfBook) {
    val author: String? = book.authors.firstOrNull()?.let(::authorSortKey)?.ifEmpty { null }
    val title: String = titleSortKey(book.title)

    // The scale of the hue starts at a purple red, so that all reds are together at the start.
    val hue: Double? = book.spineColor.hue?.let { (it + 360 - FIRST_HUE) % 360 }
    val luminance: Double = book.spineColor.luminance

    private companion object {
        const val FIRST_HUE = 340
    }
}

private val byAuthor: Comparator<SortableBook> =
    compareBy<SortableBook, String?>(nullsLast()) { it.author }.thenBy { it.title }

private val NAME_SUFFIXES = setOf("jr", "sr", "ii", "iii", "iv")
private val ARTICLES = setOf("the", "a", "an")

private fun authorSortKey(name: String): String {
    val parts = name.split(',').map(::words).filter { it.isNotEmpty() }
    val (suffixes, names) = parts.partition { part -> part.all(::isNameSuffix) }
    // The form "King, Martin Luther, Jr." already starts with the last name. "Martin Luther King, Jr." doesn't.
    if (names.size > 1) return (names + suffixes).flatten().joinToString(" ")
    val words = names.flatten() + suffixes.flatten()
    val last = words.indexOfLast { !isNameSuffix(it) }
    if (last < 0) return words.joinToString(" ")
    return (listOf(words[last]) + words.subList(0, last) + words.drop(last + 1)).joinToString(" ")
}

internal fun isNameSuffix(word: String): Boolean = word.trimEnd('.') in NAME_SUFFIXES

private fun titleSortKey(title: String): String {
    val words = words(title)
    return (if (words.size > 1 && words.first() in ARTICLES) words.drop(1) else words).joinToString(" ")
}

private fun words(text: String): List<String> =
    buildList {
        val plain = withoutAccents(text.lowercase())
        var start = 0
        // The function `split` is slow in a browser.
        for (end in 0..plain.length) if (end == plain.length || plain[end] == ' ' || plain[end] == '\t' || plain[end] == '\u00a0') {
            if (end > start) add(plain.substring(start, end))
            start = end + 1
        }
    }

// The accents of a decomposed text, where a letter and its accent are two characters.
private val COMBINING_MARKS = '\u0300'..'\u036f'

private val ACCENTS: Map<Char, String> = buildMap {
    for ((base, letters) in listOf(
        "a" to "àáâãäåāăą", "ae" to "æ", "c" to "çćĉċč", "d" to "ďđð", "e" to "èéêëēĕėęě", "g" to "ĝğġģ",
        "h" to "ĥħ", "i" to "ìíîïĩīĭįı", "j" to "ĵ", "k" to "ķ", "l" to "ĺļľŀł", "n" to "ñńņňŋ",
        "o" to "òóôõöøōŏő", "oe" to "œ", "r" to "ŕŗř", "s" to "śŝşšș", "ss" to "ß", "t" to "ţťŧț", "th" to "þ",
        "u" to "ùúûüũūŭůűų", "w" to "ŵ", "y" to "ýÿŷ", "z" to "źżž",
    )) for (letter in letters) put(letter, base)
}

private fun withoutAccents(text: String): String {
    // Most names have no accents, and a tidy-up of a large shelf needs the keys of all its books at once.
    if (text.all { it < FIRST_ACCENT }) return text
    return buildString(text.length) {
        for (char in text) if (char !in COMBINING_MARKS) append(ACCENTS[char] ?: char)
    }
}

/** No letter with an accent and no combining mark is before it. */
private const val FIRST_ACCENT = '\u00a1'
