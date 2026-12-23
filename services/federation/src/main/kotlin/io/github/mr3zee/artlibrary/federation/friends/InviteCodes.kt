package io.github.mr3zee.artlibrary.federation.friends

import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.domain.FriendLimits
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlin.uuid.Uuid

/** "Invite links" in `docs/federation.md` has the format. */
internal object InviteCodes {
    private const val ALPHABET = "abcdefghijklmnopqrstuvwxyz234567"
    private const val LENGTH = 26
    private const val KEY_BYTES = 32
    private const val HINT_LENGTH = 4
    private const val HMAC = "HmacSHA256"

    private val random = SecureRandom()

    /** 130 random bits. */
    fun create(): String = String(CharArray(LENGTH) { ALPHABET[random.nextInt(ALPHABET.length)] })

    /** The end of the code, so that its maker can tell two links apart. The rest of the code has 110 random bits. */
    fun hint(code: String): String = code.takeLast(HINT_LENGTH)

    /**
     * Proves to the maker of a code that the sender of a request has it. The proof is valid only for one request, and it doesn't
     * show the code.
     *
     * @param key the result of [key]
     */
    fun proof(key: ByteArray, friendshipId: Uuid, sender: FriendAddress, maker: FriendAddress): ByteArray {
        val id = Base64.getUrlEncoder().withoutPadding().encodeToString(friendshipId.toByteArray())
        return Mac.getInstance(HMAC).run {
            init(SecretKeySpec(key, HMAC))
            doFinal(listOf(id, sender.toString(), maker.toString()).joinToString("\n").encodeToByteArray())
        }
    }

    /**
     * Returns the key of the open invite that [proof] belongs to. It computes a proof for [FriendLimits.MAX_OPEN_INVITES] keys in
     * each case, so the time doesn't show how many invites a user has.
     */
    fun find(keys: List<ByteArray>, proof: ByteArray, proofOf: (key: ByteArray) -> ByteArray): ByteArray? {
        val padding = List((FriendLimits.MAX_OPEN_INVITES - keys.size).coerceAtLeast(0)) { ByteArray(KEY_BYTES) }
        val matches = (keys + padding).map { MessageDigest.isEqual(proofOf(it), proof) }
        return keys.zip(matches).find { it.second }?.first
    }

    /** The key that the database has in place of the code. It belongs to one maker. */
    fun key(maker: FriendAddress, code: String): ByteArray = MessageDigest.getInstance("SHA-256")
        .digest(listOf("art-library-invite-v1", maker.toString(), code).joinToString("\n").encodeToByteArray())
}
