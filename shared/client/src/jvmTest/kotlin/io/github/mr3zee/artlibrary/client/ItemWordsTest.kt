package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.export.statusWord
import io.github.mr3zee.artlibrary.client.items.nameOf
import io.github.mr3zee.artlibrary.client.items.wordsOf
import io.github.mr3zee.artlibrary.client.library.bookStatusName
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.builtInStatusesOf
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.jsonObject

/** A film, a series, and a game have their own words. A message about a book, or about another kind, is wrong on their cards. */
class ItemWordsTest {
    private val shared = File(System.getProperty("shared.directory"))
    private val texts: Map<String, String> = Json.parseToJsonElement(File(shared, "messages/en-US.json").readText()).jsonObject
        .mapValues { it.value.jsonPrimitive.content }

    /** The messages that the code of these packages names. */
    private val used: Set<String> = listOf("items", "records").flatMap { name ->
        File(shared, "client/src/commonMain/kotlin/io/github/mr3zee/artlibrary/client/$name").walkTopDown().filter { it.extension == "kt" }
            .flatMap { file -> Regex("""ClientMessages\.(\w+)""").findAll(file.readText()).map { it.groupValues[1] } }
    }.toSet()

    private val messages: Map<String, String> = texts.filterKeys { it.startsWith("client.") && functionOf(it) in used }

    private fun functionOf(id: String): String = id.removePrefix("client.").split('.', '-')
        .mapIndexed { index, word -> if (index == 0) word else word.replaceFirstChar { it.uppercase() } }.joinToString("")

    private fun String.has(vararg words: String) = Regex("""\b(${words.joinToString("|")})\b""", RegexOption.IGNORE_CASE).containsMatchIn(this)

    @Test
    fun noMessageIsAboutABook() {
        assertEquals(used.size, messages.size)
        assertTrue(messages.size > 90, "${messages.size}")
        assertEquals(emptyMap(), messages.filterValues { it.has("books?", "reads?", "reading", "unread", "authors?", "pages?", "ISBN") })
    }

    /** P-177: these words are the same in every room. */
    @Test
    fun aStatusAndAnUnfinishedLineHaveTheWordsOfTheBookRoom() {
        for (kind in ItemKind.entries - ItemKind.BOOK) {
            for (status in listOf(BuiltInStatus.POSTPONED, BuiltInStatus.DROPPED)) assertEquals(texts[bookStatusName(status).id], texts[nameOf(kind, status).id])
            assertEquals("Not finished", texts[wordsOf(kind).notFinished.id])
        }
        assertEquals("Finished", texts[nameOf(ItemKind.GAME, BuiltInStatus.FINISHED).id])
        assertEquals(emptyMap(), texts.filterValues { it.has("so far", "completed", "abandoned") })
    }

    /** The CSV files of an export have the words of the room. */
    @Test
    fun anExportHasTheSameStatusWords() {
        for (kind in ItemKind.entries) for (status in builtInStatusesOf(kind)) {
            val shown = texts[(if (kind == ItemKind.BOOK) bookStatusName(status) else nameOf(kind, status)).id]
            assertEquals(shown, statusWord(kind, status), "$kind $status")
        }
    }

    @Test
    fun eachKindHasOnlyItsWords() {
        val foreign = mapOf(
            "film" to arrayOf("series", "seasons?", "episodes?", "games?", "play\\w*", "platforms?"),
            "series" to arrayOf("films?", "games?", "play\\w*", "platforms?"),
            "game" to arrayOf("films?", "series", "seasons?", "episodes?", "watch\\w*"),
        )
        for ((kind, words) in foreign) {
            val own = messages.filterKeys { it.startsWith("client.$kind.") || it.startsWith("client.catalog.") && it.endsWith(".$kind") }
            assertTrue(own.size > 5, kind)
            assertEquals(emptyMap(), own.filterValues { it.has(*words) }, kind)
        }
        // These messages are on the cards of all kinds.
        val common = messages.filterKeys { it.startsWith("client.item.") }
        assertEquals(emptyMap(), common.filterValues { it.has("films?", "series", "seasons?", "games?", "watch\\w*", "play\\w*") })
    }
}
