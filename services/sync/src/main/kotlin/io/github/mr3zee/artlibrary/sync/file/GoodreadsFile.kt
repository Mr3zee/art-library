package io.github.mr3zee.artlibrary.sync.file

/**
 * One row of the export, with the texts of the file. A missing column is an empty text. [toString] has no text of the user, so no log can get one.
 *
 * The file also has the date added, the person who recommended the book, and facts about the purchase and the condition. The import doesn't read them.
 *
 * @property bookId the ID of the edition at Goodreads
 * @property isbn10 without the form `="…"`, which protects the zeros in a spreadsheet
 * @property isbn13 see [isbn10]
 * @property shelvesWithPositions for example `favorites (#3), poetry (#1)`
 */
data class GoodreadsRow(
    val number: Int,
    val bookId: String,
    val title: String,
    val author: String,
    val additionalAuthors: String,
    val isbn10: String,
    val isbn13: String,
    val rating: String,
    val publisher: String,
    val binding: String,
    val pages: String,
    val yearPublished: String,
    val originalYear: String,
    val dateRead: String,
    val shelves: String,
    val shelvesWithPositions: String,
    val exclusiveShelf: String,
    val review: String,
    val spoiler: String,
    val privateNotes: String,
    val readCount: String,
    val ownedCopies: String,
) {
    override fun toString(): String = "GoodreadsRow($number)"
}

/** @property number see [CsvRow.number] */
data class SkippedRow(val number: Int, val problem: RowProblem)

sealed interface GoodreadsFile {
    /** @property isEncodingGuess the user checks some titles, because the letters with accents can be wrong */
    class Books(val rows: List<GoodreadsRow>, val skipped: List<SkippedRow>, val isEncodingGuess: Boolean) : GoodreadsFile

    data class Refused(val problem: FileProblem) : GoodreadsFile
}

/** LibraryThing has the first two columns too. */
private val REQUIRED_COLUMNS = listOf("Book Id", "Title", "Exclusive Shelf")

fun readGoodreadsFile(file: ByteArray, limits: FileLimits): GoodreadsFile {
    if (file.size > limits.maxBytes) return GoodreadsFile.Refused(FileProblem.TOO_LARGE)
    if (isArchive(file)) return GoodreadsFile.Refused(FileProblem.NOT_TEXT)
    val content = decodeFile(file)
    val rows = csvRows(content.text, limits.maxColumns).iterator()
    val header = if (rows.hasNext()) rows.next() else return GoodreadsFile.Refused(FileProblem.OTHER_FORMAT)
    if (header.problem == RowProblem.WRONG_COLUMN_COUNT) return GoodreadsFile.Refused(FileProblem.TOO_LARGE)
    val columns = Columns(header.cells)
    if (header.problem != null || REQUIRED_COLUMNS.any { it !in columns }) return GoodreadsFile.Refused(FileProblem.OTHER_FORMAT)

    val books = LinkedHashMap<String, GoodreadsRow>()
    val skipped = mutableListOf<SkippedRow>()
    var count = 0
    for (row in rows) {
        if (++count > limits.maxRows) return GoodreadsFile.Refused(FileProblem.TOO_LARGE)
        val problem = row.problem ?: RowProblem.WRONG_COLUMN_COUNT.takeIf { row.cells.size != header.cells.size }
        if (problem != null) {
            skipped += SkippedRow(row.number, problem)
            continue
        }
        val book = columns.read(row)
        val sameId = books[book.bookId]
        when {
            book.bookId.isEmpty() -> skipped += SkippedRow(row.number, RowProblem.NO_ID)
            book.bookId.length > FileLimits.MAX_ID_LENGTH -> skipped += SkippedRow(row.number, RowProblem.FIELD_TOO_LONG)
            sameId == null -> books[book.bookId] = book
            sameId.copy(number = book.number) != book -> skipped += SkippedRow(row.number, RowProblem.ID_TWICE)
        }
    }
    return GoodreadsFile.Books(books.values.toList(), skipped, content.isGuess)
}

/** The columns by name, because their number and their order change between years. */
private class Columns(header: List<String>) {
    private val indexes = header.withIndex().reversed().associate { (index, name) -> name.trim().lowercase() to index }

    operator fun contains(name: String): Boolean = name.lowercase() in indexes

    fun read(row: CsvRow): GoodreadsRow {
        fun text(name: String) = indexes[name.lowercase()]?.let(row.cells::get).orEmpty().trim()
        return GoodreadsRow(
            number = row.number,
            bookId = text("Book Id"),
            title = text("Title"),
            author = text("Author"),
            additionalAuthors = text("Additional Authors"),
            isbn10 = withoutFormula(text("ISBN")),
            isbn13 = withoutFormula(text("ISBN13")),
            rating = text("My Rating"),
            publisher = text("Publisher"),
            binding = text("Binding"),
            pages = text("Number of Pages"),
            yearPublished = text("Year Published"),
            originalYear = text("Original Publication Year"),
            dateRead = text("Date Read"),
            shelves = text("Bookshelves"),
            shelvesWithPositions = text("Bookshelves with positions"),
            exclusiveShelf = text("Exclusive Shelf"),
            review = text("My Review"),
            spoiler = text("Spoiler"),
            privateNotes = text("Private Notes"),
            readCount = text("Read Count"),
            ownedCopies = text("Owned Copies"),
        )
    }

    /** Removes exactly the form `="…"`. Nothing evaluates a formula. */
    private fun withoutFormula(text: String): String =
        if (text.length >= 3 && text.startsWith("=\"") && text.endsWith("\"")) text.substring(2, text.length - 1).trim() else text
}
