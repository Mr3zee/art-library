package io.github.mr3zee.artlibrary.library.account

import java.security.MessageDigest
import java.security.SecureRandom
import kotlin.io.encoding.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.bouncycastle.crypto.generators.Argon2BytesGenerator
import org.bouncycastle.crypto.params.Argon2Parameters

interface PasswordHasher {
    suspend fun hash(password: String): String

    /** Compares [password] with the result of [hash]. For `null`, it does the same work and returns false. */
    suspend fun verify(password: String, hash: String?): Boolean

    /** Tells if [hash] has other parameters than a new hash. */
    fun isOutdated(hash: String): Boolean
}

/**
 * The cost of one hash. The default is a minimum configuration of the OWASP Password Storage Cheat Sheet.
 *
 * Before you raise the default, make the response times equal again. Until its next sign-in, an account keeps
 * a hash with the old cost. A wrong password for this account gets a faster answer than an unknown user name,
 * so the time shows that the account exists.
 */
data class Argon2Cost(val memoryKib: Int = 19_456, val iterations: Int = 2, val parallelism: Int = 1)

/**
 * Argon2id. A hash is a text in the PHC format, which has the parameters and the salt:
 * `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>`.
 */
class Argon2PasswordHasher(private val cost: Argon2Cost = Argon2Cost()) : PasswordHasher {
    private val random = SecureRandom()

    // Each running hash uses its own memory and one processor.
    private val dispatcher = Dispatchers.Default.limitedParallelism(
        (Runtime.getRuntime().availableProcessors() / 2).coerceIn(1, MAX_PARALLEL_HASHES),
    )

    /** No password has this hash, because the hash part is random too. */
    private val decoy = Encoded(cost, randomBytes(SALT_BYTES), randomBytes(HASH_BYTES))

    override suspend fun hash(password: String): String {
        val salt = randomBytes(SALT_BYTES)
        return Encoded(cost, salt, compute(password, cost, salt, HASH_BYTES)).toString()
    }

    override suspend fun verify(password: String, hash: String?): Boolean {
        val expected = hash?.let(Encoded::parse) ?: decoy
        val actual = compute(password, expected.cost, expected.salt, expected.hash.size)
        return MessageDigest.isEqual(expected.hash, actual) && hash != null
    }

    override fun isOutdated(hash: String): Boolean = Encoded.parse(hash).cost != cost

    private suspend fun compute(password: String, cost: Argon2Cost, salt: ByteArray, size: Int): ByteArray =
        withContext(dispatcher) {
            val parameters = Argon2Parameters.Builder(Argon2Parameters.ARGON2_id)
                .withVersion(Argon2Parameters.ARGON2_VERSION_13)
                .withMemoryAsKB(cost.memoryKib)
                .withIterations(cost.iterations)
                .withParallelism(cost.parallelism)
                .withSalt(salt)
                .build()
            ByteArray(size).also { result ->
                Argon2BytesGenerator().apply { init(parameters) }.generateBytes(password.encodeToByteArray(), result)
            }
        }

    private fun randomBytes(size: Int) = ByteArray(size).also(random::nextBytes)

    private class Encoded(val cost: Argon2Cost, val salt: ByteArray, val hash: ByteArray) {
        override fun toString(): String = with(cost) {
            val parameters = "m=$memoryKib,t=$iterations,p=$parallelism"
            "\$argon2id\$v=19\$$parameters\$${base64.encode(salt)}\$${base64.encode(hash)}"
        }

        companion object {
            private val base64 = Base64.withPadding(Base64.PaddingOption.ABSENT)
            private val FORMAT = Regex("[$]argon2id[$]v=19[$]m=([0-9]+),t=([0-9]+),p=([0-9]+)[$]([^$]+)[$]([^$]+)")

            fun parse(text: String): Encoded {
                val match = checkNotNull(FORMAT.matchEntire(text)) { "The stored password hash has an unknown format." }
                val (memory, iterations, parallelism, salt, hash) = match.destructured
                val cost = Argon2Cost(memory.toInt(), iterations.toInt(), parallelism.toInt())
                return Encoded(cost, base64.decode(salt), base64.decode(hash))
            }
        }
    }

    private companion object {
        const val SALT_BYTES = 16
        const val HASH_BYTES = 32
        const val MAX_PARALLEL_HASHES = 4
    }
}
