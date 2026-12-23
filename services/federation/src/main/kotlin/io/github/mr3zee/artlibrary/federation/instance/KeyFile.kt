package io.github.mr3zee.artlibrary.federation.instance

import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.NoSuchFileException
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import java.nio.file.StandardOpenOption
import java.nio.file.attribute.FileAttribute
import java.nio.file.attribute.PosixFilePermissions
import kotlin.io.path.absolute
import kotlin.io.path.exists

/** The key of the instance isn't usable. The all-in-one launcher starts the other services without `federation`. */
class InstanceKeyException(message: String, cause: Throwable? = null) : StartupException(message, cause)

/**
 * The file with the private key, in the form PKCS #8. A new key is first in a second file with the end `.next`. It replaces the
 * first file only after the database has its public key. So a stop at any time loses no key that another instance can know.
 */
internal class KeyFile(path: Path) {
    val path: Path = path.absolute()
    private val next: Path = this.path.resolveSibling("${this.path.fileName}.next")

    fun exists(): Boolean = path.exists()

    /** Returns `null` when the file is missing or has another key. */
    fun read(publicKey: InstancePublicKey): InstanceKey? = read(path, publicKey)

    fun readNext(publicKey: InstancePublicKey): InstanceKey? = read(next, publicKey)

    private fun read(file: Path, publicKey: InstancePublicKey): InstanceKey? = access("read") {
        try {
            InstanceKey.load(Files.readAllBytes(file), publicKey)
        } catch (_: NoSuchFileException) {
            null
        }
    }

    fun writeNext(key: InstanceKey) = access("write") {
        Files.createDirectories(path.parent)
        Files.deleteIfExists(next)
        val isPosix = "posix" in path.fileSystem.supportedFileAttributeViews()
        val attributes: Array<FileAttribute<*>> =
            if (isPosix) arrayOf(PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------"))) else emptyArray()
        FileChannel.open(next, setOf(StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE), *attributes).use { channel ->
            val content = ByteBuffer.wrap(key.toPkcs8())
            while (content.hasRemaining()) channel.write(content)
            channel.force(true)
        }
        // The name of the new file must survive a power failure too, because the database gets the public key next.
        if (isPosix) FileChannel.open(path.parent, StandardOpenOption.READ).use { it.force(true) }
    }

    /** Replaces the key with the next one. */
    fun promoteNext() = access("write") {
        Files.move(next, path, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        Unit
    }

    private fun <T> access(action: String, block: () -> T): T = try {
        block()
    } catch (e: IOException) {
        throw InstanceKeyException("Can't $action the instance key in $path: $e. Check FEDERATION_KEY_FILE and its directory.", e)
    }
}
