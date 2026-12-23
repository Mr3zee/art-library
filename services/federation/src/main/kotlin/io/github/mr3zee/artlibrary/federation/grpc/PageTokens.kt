package io.github.mr3zee.artlibrary.federation.grpc

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec
import kotlin.uuid.Uuid
import kotlinx.io.bytestring.ByteString

/**
 * Makes the tokens for the next page of a visit. The service stores nothing about a visit: the token has the place in the library.
 *
 * A token is encrypted, because the place has the sharing counter, and this counter shows changes of hidden books. Two tokens for the same place
 * are different. A token gives no access: each page needs all checks of the first one.
 *
 * The key is only in memory. After a restart of the service, a visit starts again.
 */
internal class PageTokens {
    private val key = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
    private val random = SecureRandom()

    /** @param boundTo the visit. [open] needs the same value. */
    fun seal(content: ByteArray, boundTo: List<String>): ByteString {
        val nonce = ByteArray(NONCE_BYTES).also(random::nextBytes)
        val cipher = cipher(Cipher.ENCRYPT_MODE, nonce, boundTo)
        return ByteString(nonce + cipher.doFinal(content))
    }

    /** Returns `null` for each value that [seal] didn't make for this visit. */
    fun open(token: ByteString, boundTo: List<String>): ByteArray? {
        if (token.size !in NONCE_BYTES + TAG_BYTES..MAX_BYTES) return null
        val bytes = token.toByteArray()
        return try {
            cipher(Cipher.DECRYPT_MODE, bytes.copyOf(NONCE_BYTES), boundTo).doFinal(bytes, NONCE_BYTES, bytes.size - NONCE_BYTES)
        } catch (_: GeneralSecurityException) {
            null
        }
    }

    private fun cipher(mode: Int, nonce: ByteArray, boundTo: List<String>): Cipher = Cipher.getInstance("AES/GCM/NoPadding").apply {
        init(mode, key, GCMParameterSpec(TAG_BYTES * 8, nonce))
        // The length of each part keeps two lists apart.
        updateAAD(boundTo.joinToString("") { "${it.length}:$it" }.encodeToByteArray())
    }

    private companion object {
        const val NONCE_BYTES = 12
        const val TAG_BYTES = 16

        /** The limit of `FriendLibraryPage.next_page_token`. */
        const val MAX_BYTES = 512
    }
}

/**
 * The place of the next page in one version of an own library.
 *
 * @property counter the sharing counter at which the library had [libraryVersion]
 * @property libraryVersion the version of `library`. It covers the items without an edition too, and a friend doesn't see them.
 * @property version the version that the friend gets
 * @property lastItem the last item of the pages before, or `null` before the first item
 * @property readsOfLastItem the number of its reads in the pages before, or `null` for all
 * @property sentItems the number of items in the pages before
 * @property editionSum the rest of [LibraryMeasure.editionSum]
 */
internal data class PagePlace(
    val counter: Long,
    val libraryVersion: ByteString,
    val version: ByteString,
    val itemCount: Int,
    val editionSum: Long,
    val lastItem: Uuid? = null,
    val readsOfLastItem: Int? = null,
    val sentItems: Int = 0,
) {
    val isAtEnd: Boolean get() = sentItems == itemCount && readsOfLastItem == null

    fun toBytes(): ByteArray = bytesOf {
        writeLong(counter)
        write(libraryVersion.toByteArray())
        write(version.toByteArray())
        writeInt(itemCount)
        writeLong(editionSum)
        write((lastItem ?: Uuid.NIL).toByteArray())
        writeInt(readsOfLastItem ?: -1)
        writeInt(sentItems)
    }

    companion object {
        fun parse(bytes: ByteArray): PagePlace? = parseBytes(bytes) {
            PagePlace(
                counter = readLong(),
                libraryVersion = ByteString(readNBytes(VERSION_BYTES)),
                version = ByteString(readNBytes(VERSION_BYTES)),
                itemCount = readInt(),
                editionSum = readLong(),
                lastItem = Uuid.fromByteArray(readNBytes(Uuid.SIZE_BYTES)).takeIf { it != Uuid.NIL },
                readsOfLastItem = readInt().takeIf { it >= 0 },
                sentItems = readInt(),
            )
        }
    }
}

internal fun bytesOf(write: DataOutputStream.() -> Unit): ByteArray =
    ByteArrayOutputStream().also { DataOutputStream(it).write() }.toByteArray()

/** Returns `null` for bytes with another format. */
internal fun <T : Any> parseBytes(bytes: ByteArray, parse: DataInputStream.() -> T): T? = try {
    DataInputStream(ByteArrayInputStream(bytes)).parse()
} catch (_: IOException) {
    null
} catch (_: IllegalArgumentException) {
    null
}
