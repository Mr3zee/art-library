package io.github.mr3zee.artlibrary.client.export

/** The parts that wait for the next [Blob]. A blob for each part would be too many objects. */
private const val PARTS_IN_BLOB = 128

private external class Blob(parts: Array<Any>, options: dynamic = definedExternally) {
    val size: Double
}

private external object URL {
    fun createObjectURL(blob: Blob): String
    fun revokeObjectURL(url: String)
}

internal actual fun newFileContent(): FileContent = BlobContent()

internal class BlobContent : FileContent {
    private var parts = mutableListOf<Any>()
    private var url: String? = null

    private var bytes = 0L

    override val size: Long get() = bytes

    override fun add(part: ByteArray) {
        parts += part
        bytes += part.size
        if (parts.size % PARTS_IN_BLOB == 0) parts = (parts.filter { it is Blob } + toBlob(parts.filter { it !is Blob })).toMutableList()
    }

    /** The address of the file for a link with `download`. It works until [drop]. */
    fun address(): String = url ?: URL.createObjectURL(toBlob(parts)).also { url = it }

    override fun drop() {
        url?.let(URL::revokeObjectURL)
        url = null
        parts.clear()
        bytes = 0
    }

    private fun toBlob(parts: List<Any>): Blob {
        val options = js("({})")
        options.type = "application/zip"
        return Blob(parts.toTypedArray(), options)
    }
}
