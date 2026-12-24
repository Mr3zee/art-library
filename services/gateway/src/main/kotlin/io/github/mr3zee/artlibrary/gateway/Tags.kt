package io.github.mr3zee.artlibrary.gateway

import io.ktor.http.HttpHeaders
import io.ktor.server.application.ApplicationCall
import java.security.MessageDigest
import kotlin.io.encoding.Base64

/** Returns a hash of [content] as a quoted tag. */
internal fun contentTag(content: ByteArray): String {
    val hash = MessageDigest.getInstance("SHA-256").digest(content)
    return "\"${Base64.UrlSafe.withPadding(Base64.PaddingOption.ABSENT).encode(hash)}\""
}

/** Returns true when the client has the content of [tag]. A proxy that compresses an answer can make its tag weak. */
internal fun ApplicationCall.hasCopyOf(tag: String): Boolean =
    request.headers.getAll(HttpHeaders.IfNoneMatch).orEmpty()
        .flatMap { it.split(',') }
        .any { it.trim().removePrefix("W/") == tag }
