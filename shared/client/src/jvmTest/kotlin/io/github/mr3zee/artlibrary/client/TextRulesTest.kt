package io.github.mr3zee.artlibrary.client

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals

/**
 * A new sentence for the user goes into `shared/messages` and not into the code. This test counts the sentences in the sources of
 * `shared/client` and `shared/domain`. `shared/messages/kotlin-sentences.txt` has the number that each file is allowed to have, and it only gets shorter.
 */
class TextRulesTest {
    private val shared = File(System.getProperty("shared.directory"))

    private val sources: Map<String, String> = listOf("client/src", "domain/src")
        .flatMap { File(shared, it).walkTopDown().filter { file -> file.extension == "kt" && "Test/" !in file.invariantSeparatorsPath } }
        .associate { it.relativeTo(shared).invariantSeparatorsPath to it.readText() }
        // The demo data has titles, reviews, and names.
        .filterKeys { "/client/memory/" !in it }
        // The names of products have no translation.
        .filterKeys { !it.endsWith("/domain/GamePlatforms.kt") }
        .toSortedMap()

    @Test
    fun noNewSentenceIsInTheCode() {
        val allowed = File(shared, "messages/kotlin-sentences.txt").readLines()
            .filter { it.isNotBlank() && !it.startsWith("#") }
            .associate { line -> line.substringAfter(' ') to line.substringBefore(' ').toInt() }
        val found = sources.mapValues { (_, code) -> sentencesOf(code) }.filterValues { it.isNotEmpty() }
        val problems = (found.keys + allowed.keys).mapNotNull { path ->
            val sentences = found[path].orEmpty()
            val limit = allowed[path] ?: 0
            when {
                sentences.size > limit -> "$path has ${sentences.size} sentences, and $limit are allowed. Put the new one into shared/messages: $sentences"
                sentences.size < limit -> "$path has only ${sentences.size} sentences now. Write this number into shared/messages/kotlin-sentences.txt, or delete the line at 0."
                else -> null
            }
        }
        assertEquals(emptyList(), problems)
    }

    @Test
    fun noCodeUsesALocale() {
        val problems = sources.flatMap { (path, code) -> LOCALE_CODE.findAll(withoutComments(code)).map { "$path: ${it.value}" } }
        assertEquals(emptyList(), problems, "The web app writes dates and numbers, see web/src/texts/Formats.ts.")
    }

    @Test
    fun findsSentencesAndLocales() {
        val code = """
            // "A comment isn't a text."
            const val KEY = "sound"
            val path = "/api/library and more"
            /* "Neither is /* this */ one." */
            val a = "Write a date."
            val b = "${'$'}name has \"more\" than ${'$'}{limit("a b")} characters."
            require(x) { "Only a developer sees it" }
            error("This state is a bug.")
        """
        assertEquals(listOf("Write a date.", "\$name has \\\"more\\\" than \${} characters."), sentencesOf(code))
        assertEquals(1, LOCALE_CODE.findAll("price.toLocaleString()").count())
    }

    private companion object {
        /** `Normalizer` of `java.text` has the same result for each locale. */
        val LOCALE_CODE = Regex("""\btoLocale\w+|\blocaleCompare\b|\bIntl\b|\bjava\.text\b(?!\.Normalizer\b)|\bjava\.time\.format\b|\bjava\.util\.Locale\b|\bString\.format\b""")

        /** The start of a call whose text is for a developer. */
        val DEVELOPER_CALL = Regex("""(?:\b(?:require|check|requireNotNull|checkNotNull)\s*\([^\n]*\)\s*\{\s*|\b(?:error|TODO|GatewayException|JsName|Suppress|IllegalStateException|IllegalArgumentException)\s*\(\s*)$""")

        /** Two words with a capital letter or a parameter at the start. */
        val SENTENCE = Regex("""^(?:\p{Lu}|\$).*\p{L}\s+\S*\p{L}""")

        fun sentencesOf(code: String): List<String> {
            val sentences = mutableListOf<String>()
            scan(code) { text, before -> if (SENTENCE.containsMatchIn(text) && !DEVELOPER_CALL.containsMatchIn(before.takeLast(160))) sentences += text }
            return sentences
        }

        fun withoutComments(code: String): String = scan(code) { _, _ -> }

        /** Calls [onText] with each string and the code before it. The code in `${}` isn't a part of the string. Returns the code without its comments. */
        fun scan(code: String, onText: (text: String, before: CharSequence) -> Unit): String {
            val kept = StringBuilder()
            var index = 0
            while (index < code.length) when {
                code.startsWith("//", index) -> index = code.indexOf('\n', index).let { if (it < 0) code.length else it }
                code.startsWith("/*", index) -> {
                    var depth = 0
                    do {
                        if (code.startsWith("/*", index)) { depth++; index += 2 }
                        else if (code.startsWith("*/", index)) { depth--; index += 2 }
                        else index++
                    } while (depth > 0 && index < code.length)
                }

                code[index] == '\'' -> {
                    val end = code.indexOf('\'', if (code[index + 1] == '\\') index + 3 else index + 2)
                    kept.append(code, index, end + 1)
                    index = end + 1
                }

                code[index] == '"' -> {
                    val quote = if (code.startsWith("\"\"\"", index)) "\"\"\"" else "\""
                    val start = index
                    val text = StringBuilder()
                    index += quote.length
                    while (!code.startsWith(quote, index)) when {
                        quote.length == 1 && code[index] == '\\' -> { text.append(code, index, index + 2); index += 2 }
                        code.startsWith("\${", index) -> {
                            index++
                            var depth = 0
                            do {
                                if (code[index] == '{') depth++ else if (code[index] == '}') depth--
                                index++
                            } while (depth > 0)
                            text.append("\${}")
                        }

                        else -> text.append(code[index++])
                    }
                    index += quote.length
                    onText(text.toString(), kept)
                    kept.append(code, start, index)
                }

                else -> kept.append(code[index++])
            }
            return kept.toString()
        }
    }
}
