package io.github.mr3zee.artlibrary.federation.friends

import io.github.mr3zee.artlibrary.domain.FriendAddress
import java.security.MessageDigest
import java.security.SecureRandom

/** "Invite links" in `docs/federation.md` has the format. */
internal object InviteCodes {
    private const val ALPHABET = "abcdefghijklmnopqrstuvwxyz234567"
    private const val LENGTH = 26

    private val random = SecureRandom()

    /** 130 random bits. */
    fun create(): String = String(CharArray(LENGTH) { ALPHABET[random.nextInt(ALPHABET.length)] })

    /** The key that the database has in place of the code. It belongs to one maker. */
    fun key(maker: FriendAddress, code: String): ByteArray = MessageDigest.getInstance("SHA-256")
        .digest(listOf("art-library-invite-v1", maker.toString(), code).joinToString("\n").encodeToByteArray())
}
