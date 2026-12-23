package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.catalog.FakeWeb
import io.github.mr3zee.artlibrary.catalog.GOOGLE_BOOKS
import io.github.mr3zee.artlibrary.catalog.OPEN_LIBRARY
import io.github.mr3zee.artlibrary.catalog.OPEN_LIBRARY_BATCH
import io.github.mr3zee.artlibrary.catalog.addFox
import io.github.mr3zee.artlibrary.catalog.batchAnswer
import io.github.mr3zee.artlibrary.catalog.batchIsbns
import io.ktor.client.engine.mock.respond
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

const val FOX = "Fantastic Mr. Fox"
const val MATILDA_ISBN = "9780140328691"

/** A book with the keys `OL<number>M` and `OL<number>W` at Open Library. */
private class SourceBook(val number: Int, val isbn: String, val title: String, val author: String) {
    fun matches(words: List<String>) = words.all { it.lowercase() in "$title $author".lowercase() }
}

private val books = listOf(
    SourceBook(45804, "9780140328721", FOX, "Roald Dahl"),
    SourceBook(45846, MATILDA_ISBN, "Matilda", "Roald Dahl"),
    SourceBook(61982, "9780140449112", "The Odyssey", "Homer"),
)

/** The books that `BooksApiSuite` needs. The record of the fox is a recorded answer. Google Books has no books. */
fun FakeWeb.addBooks() {
    json("$GOOGLE_BOOKS?q=*", "googlebooks/search-none.json")
    on("$OPEN_LIBRARY/search.json*") { request ->
        val query = checkNotNull(request.url.parameters["q"])
        val limit = checkNotNull(request.url.parameters["limit"]).toInt()
        val works = Regex("\"/works/OL(\\d+)W\"").findAll(query).map { it.groupValues[1].toInt() }.toSet()
        val found = when {
            works.isNotEmpty() -> books.filter { it.number in works }
            query.startsWith("isbn:") -> books.filter { it.isbn in query }
            else -> books.filter { it.matches(query.split(' ')) }
        }
        respond(searchAnswer(found.take(limit)).toString())
    }
    on(OPEN_LIBRARY_BATCH) { request ->
        val isbns = request.batchIsbns()
        respond(batchAnswer(books.filter { it.isbn in isbns }.associate { it.isbn to editionRecord(it).toString() }))
    }
    for (book in books) {
        val record = "$OPEN_LIBRARY/books/OL${book.number}M.json"
        redirect("$OPEN_LIBRARY/isbn/${book.isbn}.json", record)
        text(record, editionRecord(book).toString())
    }
    addFox()
}

private fun searchAnswer(found: List<SourceBook>): JsonObject = buildJsonObject {
    putJsonArray("docs") {
        for (book in found) addJsonObject {
            put("key", "/works/OL${book.number}W")
            put("title", book.title)
            putJsonArray("author_name") { add(JsonPrimitive(book.author)) }
            putJsonObject("editions") {
                putJsonArray("docs") {
                    addJsonObject {
                        put("key", "/books/OL${book.number}M")
                        put("title", book.title)
                        putJsonArray("isbn") { add(JsonPrimitive(book.isbn)) }
                    }
                }
            }
        }
    }
}

private fun editionRecord(book: SourceBook): JsonObject = buildJsonObject {
    put("key", "/books/OL${book.number}M")
    putJsonObject("type") { put("key", "/type/edition") }
    put("title", book.title)
    putJsonArray("isbn_13") { add(JsonPrimitive(book.isbn)) }
    putJsonArray("works") { addJsonObject { put("key", "/works/OL${book.number}W") } }
}
