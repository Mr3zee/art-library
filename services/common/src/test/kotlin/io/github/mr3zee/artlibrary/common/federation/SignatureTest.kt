package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Metadata
import io.grpc.Status
import org.bouncycastle.crypto.params.Ed25519PrivateKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.Base64
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The signed texts with the key `test-key-ed25519` of RFC 9421, appendix B.1.4. The expected signatures come from
 * OpenSSL. The test also makes each text a second time without the code of the project, and signs it with Bouncy Castle.
 */
class SignatureTest {
    private val path = "/$LIBRARY"
    private val message = "12036b696d".hexToByteArray()
    private val seed = PRIVATE_KEY.takeLast(32).toByteArray()
    private val publicKey = assertNotNull(InstancePublicKey.parse(PUBLIC_KEY.takeLast(32).toByteArray()))
    private val key = assertNotNull(InstanceKey.load(PRIVATE_KEY, publicKey))
    private val parameters = SignatureParameters(1782212400, NONCE, CALLER, publicKey.id)
    private val request = RequestSignature.create(key, path, message, RECEIVER, parameters)

    private fun base64(bytes: ByteArray): String = Base64.getEncoder().encodeToString(bytes)

    private fun signIndependently(text: String): String {
        val bytes = text.encodeToByteArray()
        return Ed25519Signer().run {
            init(true, Ed25519PrivateKeyParameters(seed, 0))
            update(bytes, 0, bytes.size)
            base64(generateSignature())
        }
    }

    @Test
    fun agreesWithTheVectorOfRfc9421() {
        val base = """
            "date": Tue, 20 Apr 2021 02:07:55 GMT
            "@method": POST
            "@path": /foo
            "@authority": example.com
            "content-type": application/json
            "content-length": 18
            "@signature-params": ("date" "@method" "@path" "@authority" "content-type" "content-length");created=1618884473;keyid="test-key-ed25519"
        """.trimIndent()
        val expected = "wqcAqbmYJ2ji2glfAMaRy4gruYYnx2nEFN2HN6jrnDnQCK1u02Gb04v9EDgwUPiu4A0w6vuQv5lIp5WPpBKRCw=="
        assertEquals(expected, base64(key.sign(base.encodeToByteArray())))
        assertEquals(expected, signIndependently(base))
        assertTrue(publicKey.verify(base.encodeToByteArray(), Base64.getDecoder().decode(expected)))
    }

    @Test
    fun signsARequest() {
        val headers = request.toMetadata()
        val digest = "sha-256=:hPR6QHyE4FFFySDAz7UIw7I4W+SOiVgC55SXQaM3FUY=:"
        val input = "(\"@method\" \"@path\" \"content-digest\" \"art-library-destination\");created=1782212400;" +
            "nonce=\"AAECAwQFBgcICQoLDA0ODw==\";keyid=\"a.example#wfwc2g7k2etcmolwj7nq5zgto5\";alg=\"ed25519\";" +
            "tag=\"artlibrary-federation-v1\""
        assertEquals("sig1=$input", headers.get(FederationMetadata.SIGNATURE_INPUT))
        assertEquals(digest, headers.get(FederationMetadata.CONTENT_DIGEST))
        assertEquals("b.example", headers.get(FederationMetadata.DESTINATION))
        assertEquals("sig1=:$REQUEST_SIGNATURE:", headers.get(FederationMetadata.SIGNATURE))

        val content = ByteBuffer.allocate(5 + message.size).put(0).putInt(message.size).put(message).array()
        assertEquals(digest, "sha-256=:${base64(MessageDigest.getInstance("SHA-256").digest(content))}:")
        val base = "\"@method\": POST\n\"@path\": /artlibrary.federation.v1.SharedLibraryService/ReadSharedLibrary\n" +
            "\"content-digest\": $digest\n\"art-library-destination\": b.example\n\"@signature-params\": $input"
        assertEquals(REQUEST_SIGNATURE, signIndependently(base))
    }

    @Test
    fun signsAnAnswer() {
        val digest = AnswerDigest().apply {
            add(byteArrayOf(1))
            add(byteArrayOf(2, 3))
        }
        val trailers = Metadata().apply { put(FederationMetadata.REASON, "NOT_FRIENDS") }
        val answer = assertNotNull(digest.finish(Status.NOT_FOUND, trailers))
        val signed = AnswerBinding(CALLER, RECEIVER, path, NONCE).sign(key, answer)
        assertEquals("b.example#wfwc2g7k2etcmolwj7nq5zgto5", signed.get(FederationMetadata.RESPONSE_KEY_ID))
        assertEquals(ANSWER_SIGNATURE, signed.get(FederationMetadata.RESPONSE_SIGNATURE))

        val hash = MessageDigest.getInstance("SHA-256").digest(byteArrayOf(0, 0, 0, 1, 1, 0, 0, 0, 2, 2, 3))
        val text = "art-library-response-v1\na.example\nb.example\n" +
            "/artlibrary.federation.v1.SharedLibraryService/ReadSharedLibrary\nAAECAwQFBgcICQoLDA0ODw==\n5\n" +
            "NOT_FRIENDS\n2\n${base64(hash)}\n"
        assertEquals(ANSWER_SIGNATURE, signIndependently(text))
    }

    @Test
    fun bindsAnAnswerToItsRequest() {
        val answer = AnswerSummary(status = 0, reason = "", messages = 1, hash = "hash")
        val binding = AnswerBinding(CALLER, RECEIVER, path, NONCE)
        val trailers = binding.sign(key, answer)
        assertTrue(binding.isSigned(publicKey, answer, trailers))
        for (other in listOf(
            binding.copy(caller = domain("c.example")),
            binding.copy(receiver = domain("c.example")),
            binding.copy(path = "/$COVER"),
            binding.copy(nonce = "AAECAwQFBgcICQoLDA0OEA=="),
        )) assertFalse(other.isSigned(publicKey, answer, trailers), other.toString())
        for (other in listOf(
            answer.copy(status = 5), answer.copy(reason = "X"), answer.copy(messages = 2), answer.copy(hash = "other"),
        )) assertFalse(binding.isSigned(publicKey, other, trailers), other.toString())
    }

    @Test
    fun readsOnlyTheExactProfile() {
        fun parse(change: Metadata.() -> Unit = {}) = RequestSignature.parse(request.toMetadata().apply(change))
        fun Metadata.replace(key: Metadata.Key<String>, value: String) {
            discardAll(key)
            put(key, value)
        }

        val parsed = assertNotNull(parse())
        assertEquals(parameters, parsed.parameters)
        assertContentEquals(request.signature, parsed.signature)
        assertTrue(parsed.isSignedBy(publicKey, path, message))
        assertFalse(parsed.isSignedBy(publicKey, path, message + 0))
        assertFalse(parsed.isSignedBy(publicKey, "/$COVER", message))
        assertFalse(parsed.isSignedBy(callerKey.publicKey, path, message))

        val input = "sig1=$parameters"
        val wrongInputs = listOf(
            input.replace("sig1", "sig2"),
            input.replace(" \"content-digest\"", ""),
            input.replace("\"@method\" \"@path\"", "\"@path\" \"@method\""),
            input.replace("ed25519", "hmac-sha256"),
            input.replace("artlibrary-federation-v1", "other"),
            input.replace("a.example#", "A.example#"),
            input.replace("a.example#", ""),
            input.replace("created=1782212400", "created=01782212400"),
            input.replace("created=1782212400", "created=-1"),
            input.replace("DA0ODw==", "DA0ODx=="),
            input.replace("DA0ODw==", "DA0O"),
            "$input;expires=1",
            "$input, sig2=()",
            " $input",
        )
        for (wrong in wrongInputs) {
            assertNotEquals(input, wrong)
            assertNull(parse { replace(FederationMetadata.SIGNATURE_INPUT, wrong) }, wrong)
        }
        for (header in listOf(
            FederationMetadata.SIGNATURE_INPUT,
            FederationMetadata.SIGNATURE,
            FederationMetadata.CONTENT_DIGEST,
            FederationMetadata.DESTINATION,
        )) {
            assertNull(parse { discardAll(header) }, header.name())
            assertNull(parse { put(header, get(header)!!) }, header.name())
        }
        assertNull(parse { replace(FederationMetadata.SIGNATURE, "sig1=:AAAA:") })
    }

    private companion object {
        val PRIVATE_KEY: ByteArray =
            Base64.getDecoder().decode("MC4CAQAwBQYDK2VwBCIEIJ+DYvh6SEqVTm50DFtMDoQikTmiCqirVv9mWG9qfSnF")
        val PUBLIC_KEY: ByteArray =
            Base64.getDecoder().decode("MCowBQYDK2VwAyEAJrQLj5P/89iXES9+vFgrIy29clF9CC/oPPsw3c5D0bs=")
        const val REQUEST_SIGNATURE =
            "UyfN06l03GPAWSWrxVbhnepWEcPg3z7e1v5u5IMVedWg5PvNwFJeJuMW1sfiJ+GzWcbJf5zUOyf75q7BQ5HWAQ=="
        const val ANSWER_SIGNATURE =
            "f8GeSGxOQbe3IBD6Uh2W4AhJLkdXIqRxpXQIbNNA5z4pHcqTaIa17/lpT/HIRVIro+0lTN0OOT4NCn4Wz/a7Bw=="
    }
}
