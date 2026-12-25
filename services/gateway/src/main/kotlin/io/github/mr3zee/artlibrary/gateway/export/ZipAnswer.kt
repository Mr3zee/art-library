package io.github.mr3zee.artlibrary.gateway.export

import io.github.mr3zee.artlibrary.api.export.ArchiveFile
import io.github.mr3zee.artlibrary.api.export.JsonFile
import io.github.mr3zee.artlibrary.api.export.TextFile
import io.github.mr3zee.artlibrary.api.export.archiveJson
import io.ktor.utils.io.ByteWriteChannel
import io.ktor.utils.io.writeFully
import java.io.ByteArrayOutputStream
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.json.encodeToStream

/**
 * Writes a ZIP file to a browser. The memory has the compressed bytes since the last [send], which waits for a slow browser.
 */
internal class ZipAnswer(private val browser: ByteWriteChannel) {
    private val buffer = ByteArrayOutputStream()
    private val zip = ZipOutputStream(buffer)

    fun add(file: ArchiveFile) {
        start(file.name)
        when (file) {
            is JsonFile<*> -> file.writeTo(zip)
            is TextFile -> file.parts.forEach(::addText)
        }
    }

    /** Starts a file for [addText]. The next file ends it. */
    fun start(name: String, level: Int = Deflater.DEFAULT_COMPRESSION) {
        zip.setLevel(level)
        zip.putNextEntry(ZipEntry(name))
    }

    fun addText(text: String) = zip.write(text.encodeToByteArray())

    /** A picture is compressed already. [write] gets a function for each part of its content. */
    suspend fun picture(name: String, write: suspend (suspend (ByteArray) -> Unit) -> Unit) {
        start(name, Deflater.NO_COMPRESSION)
        write { part ->
            zip.write(part)
            send()
        }
    }

    suspend fun send() {
        browser.writeFully(buffer.toByteArray())
        buffer.reset()
        browser.flush()
    }

    /** Writes the end of the file only after [write] had no error, so an incomplete file is never a valid one. */
    suspend fun complete(write: suspend (ZipAnswer) -> Unit) {
        write(this)
        zip.finish()
        send()
    }
}

@OptIn(ExperimentalSerializationApi::class)
private fun <T> JsonFile<T>.writeTo(zip: ZipOutputStream) = archiveJson.encodeToStream(serializer, value, zip)
