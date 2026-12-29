package io.github.mr3zee.artlibrary.sync.file

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset

/** Why the import takes nothing from a file. */
enum class FileProblem {
    /** The file, its number of rows, or its number of columns is over the limit. */
    TOO_LARGE,

    /** A zip file or an Excel file, also with another name. */
    NOT_TEXT,

    /** The header doesn't have the columns of an export of this service. */
    OTHER_FORMAT,
}

/** @property isGuess the bytes aren't valid UTF-8, so the user checks some titles */
internal class FileText(val text: String, val isGuess: Boolean)

private val ZIP = byteArrayOf(0x50, 0x4B)
private val OLD_EXCEL = byteArrayOf(0xD0.toByte(), 0xCF.toByte(), 0x11, 0xE0.toByte())
private val UTF_16_LE = byteArrayOf(0xFF.toByte(), 0xFE.toByte())
private val UTF_16_BE = byteArrayOf(0xFE.toByte(), 0xFF.toByte())

/** Only a zip file has these two bytes after `PK`. A header can also start with the letters `PK`. */
private val ZIP_RECORDS = setOf(3 to 4, 5 to 6, 7 to 8)

internal fun isArchive(file: ByteArray): Boolean =
    file.startsWith(OLD_EXCEL) || file.startsWith(ZIP) && file.size >= 4 && (file[2].toInt() to file[3].toInt()) in ZIP_RECORDS

/** UTF-8, or UTF-16 with a byte order mark. Anything else is Windows-1252. The text has no character with the code 0: Postgres can't store it. */
internal fun decodeFile(file: ByteArray): FileText = decode(file).let { FileText(it.text.replace("\u0000", ""), it.isGuess) }

private fun decode(file: ByteArray): FileText {
    if (file.startsWith(UTF_16_LE) || file.startsWith(UTF_16_BE)) return FileText(String(file, Charsets.UTF_16), isGuess = false)
    return try {
        FileText(Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(file)).toString().removePrefix("\uFEFF"), isGuess = false)
    } catch (_: CharacterCodingException) {
        FileText(String(file, Charset.forName("windows-1252")), isGuess = true)
    }
}

private fun ByteArray.startsWith(start: ByteArray): Boolean = size >= start.size && start.indices.all { this[it] == start[it] }
