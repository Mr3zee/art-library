package io.github.mr3zee.artlibrary.client.export

import java.io.ByteArrayOutputStream

/** Keeps the content in the memory, because only tests use it. */
internal class MemoryContent : FileContent {
    private val content = ByteArrayOutputStream()

    override val size: Long get() = content.size().toLong()

    override fun add(part: ByteArray) = content.write(part)

    override fun drop() = content.reset()
}

internal actual fun newFileContent(): FileContent = MemoryContent()
