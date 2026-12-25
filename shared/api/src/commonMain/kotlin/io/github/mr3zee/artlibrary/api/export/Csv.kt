package io.github.mr3zee.artlibrary.api.export

/** Without this mark, some spreadsheets don't read the file as UTF-8. */
private const val BYTE_ORDER_MARK = "\uFEFF"

/** A spreadsheet runs a cell that starts with one of these as a formula. The last four are the wide forms, which some spreadsheets accept too. */
private const val FORMULA_STARTS = "=+-@\t\r\n＝＋－＠"

/** The file starts with the names of the columns. */
internal class CsvFile(private val columns: List<String>) {
    private val text = StringBuilder(BYTE_ORDER_MARK).also { it.row(columns) }

    /** @param cells one for each column. `null` is an empty cell. */
    fun add(cells: List<Any?>) {
        check(cells.size == columns.size) { "The row has ${cells.size} cells, and the file has ${columns.size} columns." }
        text.row(cells.map { it?.toString().orEmpty() })
    }

    override fun toString(): String = text.toString()

    private fun StringBuilder.row(cells: List<String>) {
        cells.joinTo(this, separator = ",", postfix = "\r\n", transform = ::csvCell)
    }
}

/**
 * One cell by RFC 4180. A cell that a spreadsheet could run as a formula gets a `'` as its first character. A spreadsheet then shows it as text. The
 * JSON files have the exact text.
 */
internal fun csvCell(text: String): String {
    val safe = if (text.isNotEmpty() && text.first() in FORMULA_STARTS) "'$text" else text
    return if (safe.any { it == ',' || it == '"' || it == '\n' || it == '\r' }) "\"${safe.replace("\"", "\"\"")}\"" else safe
}
