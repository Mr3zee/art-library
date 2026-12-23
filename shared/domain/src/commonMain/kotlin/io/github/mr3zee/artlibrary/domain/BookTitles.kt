package io.github.mr3zee.artlibrary.domain

/**
 * Compares two titles without case, spaces, and punctuation. The copy of a friend's book uses it, because the library of
 * a friend can show one book and have the key of another one.
 */
fun isSameTitle(first: String, second: String): Boolean {
    val firstWords = first.letters()
    val secondWords = second.letters()
    // A title with only punctuation has no letters to compare.
    return if (firstWords.isEmpty() || secondWords.isEmpty()) first.trim() == second.trim() else firstWords == secondWords
}

/**
 * Compares the authors of two books with the same title. The sources write one name in different ways, for example with initials. So one
 * common word of a name is enough. Without the authors of one book, there is nothing to compare.
 */
fun canHaveSameAuthor(first: List<String>, second: List<String>): Boolean {
    val firstWords = first.words()
    val secondWords = second.words()
    return firstWords.isEmpty() || secondWords.isEmpty() || firstWords.any { it in secondWords }
}

/** An initial is no word. */
private fun List<String>.words(): Set<String> =
    flatMap { name -> name.map { if (it.isLetterOrDigit()) it else ' ' }.joinToString("").lowercase().split(' ') }.filter { it.length > 1 }.toSet()

private fun String.letters() = filter { it.isLetterOrDigit() }.lowercase()
