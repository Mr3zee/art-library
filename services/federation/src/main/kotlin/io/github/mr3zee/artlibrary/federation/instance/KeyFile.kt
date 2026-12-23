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
import kotlin.io.path.listDirectoryEntries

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

    private fun read(file: Path, publicKey: InstancePublicKey): InstanceKey? = bytes(file)?.let { InstanceKey.load(it, publicKey) }

    /** Returns the key in the file, whatever the database expects. `null` when the file is missing or has no valid key. */
    fun readAny(): InstanceKey? = bytes(path)?.let { InstanceKey.load(it) }

    fun readAnyNext(): InstanceKey? = bytes(next)?.let { InstanceKey.load(it) }

    private fun bytes(file: Path): ByteArray? = access("read") {
        try {
            Files.readAllBytes(file)
        } catch (_: NoSuchFileException) {
            null
        }
    }

    /** `name.replaced-1`, `name.replaced-2`, and so on. The first name without a file is the last one. */
    private fun copyNames(file: Path): Sequence<Path> = generateSequence(1) { it + 1 }.map { file.resolveSibling("${file.fileName}.replaced-$it") }

    /** The administrator can delete some of the copies, so the numbers can have gaps. */
    private fun copies(): List<Path> = access("read") {
        if (path.parent.exists()) path.parent.listDirectoryEntries("${path.fileName}*.replaced-*").sorted() else emptyList()
    }

    /** Finds the copy that a repair or a rotation made of the file with [publicKey]. */
    fun findCopy(publicKey: InstancePublicKey): Path? = copies().find { read(it, publicKey) != null }

    /** Copies the first file to a new name in the same directory, so a repair destroys no key. Returns the copy, also when it exists already. */
    fun keepCopy(): Path? = bytes(path)?.let { content ->
        copies().find { content.contentEquals(bytes(it)) } ?: access("write") { copyNames(path).first { !it.exists() }.also { create(it, content) } }
    }

    /** Moves the second file to a new name. It can have the only copy of a key that other instances know. Returns `null` without a file. */
    private fun moveNextAside(): Path? {
        if (!next.exists()) return null
        // Without REPLACE_EXISTING, the move never destroys another file.
        return copyNames(next).first { !it.exists() }.also { Files.move(next, it) }
    }

    /**
     * Writes the keys to another directory, with the names that a restore needs.
     *
     * @throws InstanceKeyException when the directory already has such a file. It can be the only copy of another key.
     */
    fun writeBackup(directory: Path, current: InstanceKey, next: InstanceKey?): List<Path> = access("write", directory) {
        Files.createDirectories(directory)
        val files = listOfNotNull(next?.let { this.next to it }, path to current).map { (file, key) -> directory.resolve(file.fileName) to key }
        // Also without a next key: an old file would later look like a part of this backup.
        listOf(path, this.next).map { directory.resolve(it.fileName) }.find { it.exists() }?.let {
            throw InstanceKeyException("The file $it exists already. Use an empty directory for each backup.")
        }
        files.map { (file, key) -> file.also { create(it, key.toPkcs8()) } }
    }

    /** Returns the new name of the file that was there before. */
    fun writeNext(key: InstanceKey): Path? = access("write") {
        Files.createDirectories(path.parent)
        moveNextAside().also { create(next, key.toPkcs8()) }
    }

    private fun create(file: Path, bytes: ByteArray) {
        val isPosix = "posix" in path.fileSystem.supportedFileAttributeViews()
        val attributes: Array<FileAttribute<*>> =
            if (isPosix) arrayOf(PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------"))) else emptyArray()
        FileChannel.open(file, setOf(StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE), *attributes).use { channel ->
            val content = ByteBuffer.wrap(bytes)
            while (content.hasRemaining()) channel.write(content)
            channel.force(true)
        }
        // The name of the new file must survive a power failure too, because the database gets the public key next.
        if (isPosix) FileChannel.open(file.parent, StandardOpenOption.READ).use { it.force(true) }
    }

    /** Replaces the key with the next one. */
    fun promoteNext() = access("write") {
        Files.move(next, path, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        Unit
    }

    private fun <T> access(action: String, target: Path = path, block: () -> T): T = try {
        block()
    } catch (e: IOException) {
        throw InstanceKeyException("Can't $action the instance key in $target: $e. Check the directory and its owner.", e)
    }
}
