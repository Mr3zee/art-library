package io.github.mr3zee.artlibrary.library.account

import java.security.MessageDigest
import java.security.SecureRandom
import kotlin.io.encoding.Base64

/** Creates session tokens and invite codes. */
internal object Secrets {
    private const val TOKEN_BYTES = 32
    private const val CODE_LENGTH = 20

    /** Has no characters that look alike: no I, L, O, and U. */
    private const val CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

    private val random = SecureRandom()
    private val base64 = Base64.UrlSafe.withPadding(Base64.PaddingOption.ABSENT)

    /** 256 random bits. */
    fun newToken(): String = base64.encode(ByteArray(TOKEN_BYTES).also(random::nextBytes))

    /** 100 random bits. */
    fun newInviteCode(): String =
        String(CharArray(CODE_LENGTH) { CODE_ALPHABET[random.nextInt(CODE_ALPHABET.length)] })

    /** A secret is random and long, so it needs no slow hash and no salt. */
    fun hash(secret: String): ByteArray = MessageDigest.getInstance("SHA-256").digest(secret.encodeToByteArray())
}
