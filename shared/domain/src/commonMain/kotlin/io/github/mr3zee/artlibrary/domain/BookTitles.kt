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

private fun String.letters() = filter { it.isLetterOrDigit() }.lowercase()
