package io.github.mr3zee.artlibrary.domain

private const val INVISIBLE = "\u200B\u200C\u200D\u2060\uFEFF"

/**
 * Changes each Unicode space, for example a non-breaking space from a web page, to a plain one. Removes the characters
 * without a width. Keeps line breaks.
 */
internal fun String.withPlainSpaces(): String =
    filterNot { it in INVISIBLE }.map { if (it.isWhitespace() && it !in "\n\r") ' ' else it }.joinToString("")
