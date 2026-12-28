package io.github.mr3zee.artlibrary.client.export

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.GatewayHttp

/** The copy of everything that the user has. `docs/media-model.md` describes the file. */
interface ExportApi {
    /**
     * Gets the ZIP file part by part. It fails with [ApiErrorCode.TOO_MANY_REQUESTS] less than a minute after the last start, and with
     * [ApiErrorCode.EXPORT_TOO_LARGE]. After a failure, the parts are worth nothing.
     *
     * @param receive gets each part, in the order of the file
     * @return the name for the file
     */
    suspend fun export(request: ExportRequest, receive: (ByteArray) -> Unit): String
}

internal class HttpExportApi(private val http: GatewayHttp) : ExportApi {
    override suspend fun export(request: ExportRequest, receive: (ByteArray) -> Unit): String {
        val end = ZipEnd()
        val name = http.download("library/export", request) { part ->
            end.add(part)
            receive(part)
        }
        // A proxy can hide that the connection broke.
        if (!end.isThere) throw GatewayException("The file has no end.")
        return name ?: "art-library.zip"
    }
}

/** Finds out if the last bytes are the end record of a ZIP file. The gateway writes no comment, so the record has a fixed length. */
internal class ZipEnd {
    private var last = ByteArray(0)

    fun add(part: ByteArray) {
        last = (last + part.takeLast(RECORD).toByteArray()).takeLast(RECORD).toByteArray()
    }

    val isThere: Boolean get() = last.size == RECORD && last.copyOf(START.size).contentEquals(START)

    private companion object {
        const val RECORD = 22
        val START = byteArrayOf('P'.code.toByte(), 'K'.code.toByte(), 5, 6)
    }
}
