package io.github.mr3zee.artlibrary.sync.file

/**
 * The limits of an uploaded file. The defaults are the ones of a new instance.
 *
 * @property maxRows without the header
 */
data class FileLimits(val maxBytes: Int = 10 * 1024 * 1024, val maxRows: Int = 20_000, val maxColumns: Int = 200) {
    companion object {
        const val MAX_FIELD_LENGTH = 100_000

        /** Of the ID of a book. The ones of Goodreads have at most 10 digits. The index of the database can't have a very long one. */
        const val MAX_ID_LENGTH = 200
    }
}

/** Why a row of a file isn't in the import. */
enum class RowProblem {
    /** A field starts with a quote, and the file ends before the closing quote. The rows after it are a part of this field. */
    OPEN_QUOTE,
    FIELD_TOO_LONG,

    /** The row has more or fewer fields than the header, so a value can be in the wrong column. */
    WRONG_COLUMN_COUNT,

    /** The row has no ID of the book, so a second import can't know the book again. */
    NO_ID,

    /** A row above has the same ID, and its values differ. */
    ID_TWICE,
}

/**
 * One row of a CSV file.
 *
 * @property number the number that a spreadsheet shows. The header has the number 1. A line break inside a field doesn't count.
 * @property problem `null` when [cells] is complete
 */
internal class CsvRow(val number: Int, val cells: List<String>, val problem: RowProblem?)

/**
 * Reads the rows one by one, with the rules of RFC 4180. A quote in the middle of a field without quotes is a normal character, so `="0123456789"` stays as
 * it is. Skips empty lines. A row never holds more than the limits allow.
 */
internal fun csvRows(text: String, maxColumns: Int): Sequence<CsvRow> = sequence {
    val reader = CsvReader(text, maxColumns)
    var number = 0
    while (!reader.isAtEnd) {
        val row = reader.readRow(++number)
        val isEmptyLine = row.problem == null && row.cells.all { it.isEmpty() } && row.cells.size == 1
        if (!isEmptyLine) yield(row)
    }
}

private class CsvReader(private val text: String, private val maxColumns: Int) {
    private var position = 0
    private var problem: RowProblem? = null

    val isAtEnd: Boolean get() = position >= text.length

    fun readRow(number: Int): CsvRow {
        problem = null
        val cells = mutableListOf<String>()
        do {
            val cell = readCell()
            if (cells.size < maxColumns) cells += cell else problem = problem ?: RowProblem.WRONG_COLUMN_COUNT
        } while (skip(','))
        skipLineBreak()
        return CsvRow(number, cells, problem)
    }

    /** Stops before the comma, the line break, or the end of the text. */
    private fun readCell(): String {
        val cell = StringBuilder()
        if (skip('"')) readQuoted(cell)
        while (!isAtEnd && text[position] !in ",\r\n") cell.add(text[position++])
        return cell.toString()
    }

    /** Starts after the opening quote, and stops after the closing one. */
    private fun readQuoted(cell: StringBuilder) {
        while (!isAtEnd) {
            val char = text[position++]
            // Two quotes are one quote of the text.
            if (char == '"' && !skip('"')) return
            cell.add(char)
        }
        problem = RowProblem.OPEN_QUOTE
    }

    private fun StringBuilder.add(char: Char) {
        if (length < FileLimits.MAX_FIELD_LENGTH) append(char) else problem = problem ?: RowProblem.FIELD_TOO_LONG
    }

    private fun skip(char: Char): Boolean = (!isAtEnd && text[position] == char).also { if (it) position++ }

    private fun skipLineBreak() {
        skip('\r')
        skip('\n')
    }
}
