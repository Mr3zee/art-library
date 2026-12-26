package io.github.mr3zee.artlibrary.client.export

/** The content of a file that arrives in parts. */
internal interface FileContent {
    val size: Long

    fun add(part: ByteArray)

    /** Nobody can use the content after it. */
    fun drop()
}

/** A browser can put the content on the disk, so a large file doesn't fill the memory of the page. */
internal expect fun newFileContent(): FileContent
