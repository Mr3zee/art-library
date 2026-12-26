package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.common.StartupException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.IOException
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import java.nio.file.StandardOpenOption
import java.nio.ByteBuffer
import kotlin.io.path.createDirectories
import kotlin.io.path.deleteIfExists
import kotlin.io.path.exists
import kotlin.io.path.fileSize
import kotlin.io.path.isWritable
import kotlin.io.path.readBytes

/**
 * The directory of the cover files. The key of a cover is the name of its file. A smaller version of the cover has the
 * name `{key}-{longest side}`.
 */
internal class CoverFiles private constructor(private val directory: Path) {
    suspend fun write(key: String, content: ByteArray) = withContext(Dispatchers.IO) { writeNow(key, content) }

    /** Blocks the thread. Does nothing when the file exists. */
    fun writeNow(key: String, content: ByteArray) {
        val target = path(key)
        if (target.exists()) return
        target.parent.createDirectories()
        val temporary = Files.createTempFile(directory, "upload-", ".tmp")
        try {
            FileChannel.open(temporary, StandardOpenOption.WRITE).use { channel ->
                val buffer = ByteBuffer.wrap(content)
                while (buffer.hasRemaining()) channel.write(buffer)
                // The database row must not outlive the content after a power failure.
                channel.force(true)
            }
            Files.move(temporary, target, StandardCopyOption.ATOMIC_MOVE)
        } finally {
            temporary.deleteIfExists()
        }
    }

    /** Blocks the thread. A missing file isn't an error. */
    fun deleteNow(key: String) {
        path(key).deleteIfExists()
    }

    suspend fun delete(key: String) = withContext(Dispatchers.IO) { deleteNow(key) }

    /** Returns `null` when the file doesn't exist. */
    suspend fun open(key: String): FileChannel? = withContext(Dispatchers.IO) {
        path(key).takeIf { it.exists() }?.let { FileChannel.open(it, StandardOpenOption.READ) }
    }

    /** Returns `null` when the file doesn't exist. */
    suspend fun sizeOf(key: String): Long? = withContext(Dispatchers.IO) { path(key).takeIf { it.exists() }?.fileSize() }

    suspend fun read(key: String): ByteArray = withContext(Dispatchers.IO) { path(key).readBytes() }

    suspend fun exists(key: String): Boolean = withContext(Dispatchers.IO) { path(key).exists() }

    // Subdirectories keep each directory small.
    private fun path(key: String): Path = directory.resolve(key.take(2)).resolve(key)

    companion object {
        /** @throws StartupException when the service can't write to [directory] */
        fun open(directory: Path): CoverFiles {
            try {
                directory.createDirectories()
            } catch (e: IOException) {
                throw StartupException("Can't create the cover directory ${directory.toAbsolutePath()}: $e", e)
            }
            if (!directory.isWritable()) {
                throw StartupException(
                    "The service can't write to the cover directory ${directory.toAbsolutePath()}. " +
                        "Check its owner, or set CATALOG_COVER_DIR.",
                )
            }
            return CoverFiles(directory)
        }
    }
}
