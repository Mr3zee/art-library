package io.github.mr3zee.artlibrary.domain

private val LINE = Regex("[;\\n\\r]")

/** The words that a last name of more than one word can start with. */
private val PARTICLES = setOf(
    "al", "ben", "bin", "da", "de", "del", "della", "den", "der", "di", "dos", "du", "el", "ibn", "la", "le", "mac", "san",
    "st", "ten", "ter", "van", "von",
)

/**
 * Reads the names of the authors as a person types them.
 *
 * - With a semicolon or a line break, only these characters are between two names. A comma belongs to a name.
 * - Otherwise a comma is between two names, except in one name with the last name first: `Le Guin, Ursula K.`. The text
 *   has this form when it has two parts, the first part has no initial, and one of these is true: the first part is one
 *   word, it starts with a particle like `Le` or `van`, or the second part is one word or ends with an initial.
 * - `Jr.`, `Sr.`, `II`, and similar words belong to the name before the comma.
 *
 * A name keeps the order of its words.
 */
fun parseAuthors(text: String): List<String> {
    if (LINE.containsMatchIn(text)) return text.split(LINE).map { it.withPlainSpaces().trim() }.filter { it.isNotEmpty() }
    val line = text.withPlainSpaces().trim()
    val names = mutableListOf<String>()
    for (part in line.split(',').map { it.trim() }.filter { it.isNotEmpty() }) {
        if (names.isNotEmpty() && isNameSuffix(part.lowercase())) names[names.lastIndex] += ", $part" else names += part
    }
    return if (names.size == 2 && isLastNameFirst(names[0], names[1])) listOf(names.joinToString(", ")) else names
}

private fun isLastNameFirst(first: String, second: String): Boolean {
    val last = first.substringBefore(',').split(' ').filter { it.isNotEmpty() }
    val given = second.substringBefore(',').split(' ').filter { it.isNotEmpty() }
    if (last.any(::isInitial)) return false
    return last.size == 1 || last.first().lowercase().trimEnd('.') in PARTICLES || given.size == 1 || isInitial(given.last())
}

/** Also finds initials without a space between them, for example `J.R.R.`. */
private fun isInitial(word: String): Boolean =
    word.length == 1 || word.endsWith('.') && word.dropLast(1).split('.').all { it.length == 1 }
