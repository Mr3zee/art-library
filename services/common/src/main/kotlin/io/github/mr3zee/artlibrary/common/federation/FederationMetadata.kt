package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Metadata
import io.grpc.MethodDescriptor
import java.io.ByteArrayInputStream
import java.io.InputStream

internal object FederationMetadata {
    val CONTENT_DIGEST = key("content-digest")
    val DESTINATION = key("art-library-destination")
    val SIGNATURE_INPUT = key("signature-input")
    val SIGNATURE = key("signature")

    val REASON = key("art-library-reason")
    val TIME = key("art-library-time")
    val RETRY_AFTER = key("art-library-retry-after")
    val RESPONSE_KEY_ID = key("art-library-response-keyid")
    val RESPONSE_SIGNATURE = key("art-library-response-signature")

    private fun key(name: String): Metadata.Key<String> = Metadata.Key.of(name, Metadata.ASCII_STRING_MARSHALLER)
}

/** Returns `null` when [key] is missing or is there more than one time. */
internal fun Metadata.single(key: Metadata.Key<String>): String? = getAll(key)?.singleOrNull()

/** Gives the bytes of a message to the code without a change. */
internal object ByteArrayMarshaller : MethodDescriptor.Marshaller<ByteArray> {
    override fun stream(value: ByteArray): InputStream = ByteArrayInputStream(value)
    override fun parse(stream: InputStream): ByteArray = stream.readBytes()
}
