package io.github.mr3zee.artlibrary.sync.file

/**
 * Changes the HTML of a review or of notes to text. Paragraphs and line breaks stay. A link becomes its text and its address, and a picture its address.
 *
 * Only the names in [TAGS] are tags. Another text in angle brackets stays, because the user can have written it.
 */
internal fun htmlToText(html: String): String {
    val source = html.replace("\r\n", "\n").replace('\r', '\n')
    val out = StringBuilder()
    var link: String? = null
    var linkStart = 0

    fun endLink() {
        val address = link ?: return
        link = null
        if (address !in out.substring(linkStart)) out.append(if (out.length > linkStart) " ($address)" else address)
    }

    var position = 0
    for (tag in TAG.findAll(source)) {
        val name = tag.groupValues[2].lowercase()
        if (name !in TAGS) continue
        out.append(decodeEntities(source.substring(position, tag.range.first)))
        position = tag.range.last + 1
        val isEnd = tag.groupValues[1].isNotEmpty()
        when (name) {
            "br" -> out.append('\n')
            "p" -> out.endWithLineBreaks(2)
            "li" -> {
                out.endWithLineBreaks(1)
                if (!isEnd) out.append("- ")
            }
            "a" -> {
                endLink()
                if (!isEnd) {
                    link = attribute(tag.value, "href")
                    linkStart = out.length
                }
            }
            "img" -> attribute(tag.value, "src")?.let(out::append)
            in BLOCKS -> out.endWithLineBreaks(1)
        }
    }
    out.append(decodeEntities(source.substring(position)))
    endLink()
    // The library stores no other control character.
    return out.filterNot { it.isISOControl() && it !in "\n\t" }.trim().toString()
}

/** The name is group 2. A tag has no angle bracket inside, so the search reads each character a fixed number of times. */
private val TAG = Regex("<(/?)([a-zA-Z][a-zA-Z0-9]*)(?:[\\s/][^<>]*)?>")
private val BLOCKS = setOf("div", "blockquote", "ul", "ol", "pre", "hr", "h1", "h2", "h3", "h4", "h5", "h6")
private val TAGS = BLOCKS + setOf("br", "p", "li", "a", "img", "b", "i", "u", "s", "em", "strong", "strike", "del", "span", "font", "small", "sub", "sup", "code", "cite")

private val ATTRIBUTES = listOf("href", "src").associateWith { Regex("\\s$it\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s\"'>]+))", RegexOption.IGNORE_CASE) }

private fun attribute(tag: String, name: String): String? {
    val values = ATTRIBUTES.getValue(name).find(tag)?.groupValues?.drop(1) ?: return null
    return decodeEntities(values.joinToString("")).trim().ifEmpty { null }
}

private fun StringBuilder.endWithLineBreaks(count: Int) {
    if (isEmpty()) return
    val present = length - indexOfLast { it != '\n' } - 1
    repeat(count - present) { append('\n') }
}

private val ENTITY = Regex("&(?:#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]{2,8}));")
private val NAMED = mapOf(
    "amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'", "nbsp" to " ", "hellip" to "…", "mdash" to "—", "ndash" to "–",
    "lsquo" to "‘", "rsquo" to "’", "ldquo" to "“", "rdquo" to "”",
)

/** An unknown entity stays as it is. */
private fun decodeEntities(text: String): String = ENTITY.replace(text) { match ->
    val (decimal, hex, name) = match.destructured
    val code = decimal.toIntOrNull() ?: hex.toIntOrNull(16)
    val decoded = if (code == null) NAMED[name] else code.takeIf { Character.isValidCodePoint(it) && it !in 0xD800..0xDFFF }?.let(Character::toString)
    decoded ?: match.value
}
