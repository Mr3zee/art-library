package io.github.mr3zee.artlibrary.gateway.export

import io.github.mr3zee.artlibrary.api.export.ArchiveFile
import io.ktor.utils.io.ByteWriteChannel
import io.ktor.utils.io.writeFully
import java.io.ByteArrayOutputStream
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** Writes a ZIP file to a browser. A slow browser slows down [write] and [picture], so the memory has only the last part. */
internal class ZipAnswer(private val browser: ByteWriteChannel) {
    private val buffer = ByteArrayOutputStream()
    private val zip = ZipOutputStream(buffer)

    suspend fun write(file: ArchiveFile) = entry(file.name, Deflater.DEFAULT_COMPRESSION) { zip.write(file.text.encodeToByteArray()) }

    /** A picture is compressed already. [write] gets a function for each part of its content. */
    suspend fun picture(name: String, write: suspend (suspend (ByteArray) -> Unit) -> Unit) = entry(name, Deflater.NO_COMPRESSION) {
        write { part ->
            zip.write(part)
            send()
        }
    }

    /** Writes the end of the file only after [write] had no error, so an incomplete file is never a valid one. */
    suspend fun complete(write: suspend (ZipAnswer) -> Unit) {
        write(this)
        zip.finish()
        send()
    }

    private suspend fun entry(name: String, level: Int, write: suspend () -> Unit) {
        zip.setLevel(level)
        zip.putNextEntry(ZipEntry(name))
        write()
        zip.closeEntry()
        send()
    }

    private suspend fun send() {
        browser.writeFully(buffer.toByteArray())
        buffer.reset()
        browser.flush()
    }
}
