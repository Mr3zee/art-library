package io.github.mr3zee.artlibrary.api.export

/** Without this mark, some spreadsheets don't read the file as UTF-8. */
private const val BYTE_ORDER_MARK = "\uFEFF"

/** A spreadsheet runs a cell that starts with one of these as a formula. The last four are the wide forms, which some spreadsheets accept too. */
private const val FORMULA_STARTS = "=+-@\t\r\n＝＋－＠"

/** The first line of a file: the names of the columns. */
internal fun csvStart(columns: List<String>): String = BYTE_ORDER_MARK + csvRow(columns)

/** @param cells `null` is an empty cell */
internal fun csvRow(cells: List<Any?>): String =
    cells.joinToString(separator = ",", postfix = "\r\n") { csvCell(it?.toString().orEmpty()) }

/**
 * One cell by RFC 4180. A cell that a spreadsheet could run as a formula gets a `'` as its first character. A spreadsheet then shows it as text. The
 * JSON files have the exact text.
 */
internal fun csvCell(text: String): String {
    val safe = if (text.isNotEmpty() && text.first() in FORMULA_STARTS) "'$text" else text
    return if (safe.any { it == ',' || it == '"' || it == '\n' || it == '\r' }) "\"${safe.replace("\"", "\"\"")}\"" else safe
}
