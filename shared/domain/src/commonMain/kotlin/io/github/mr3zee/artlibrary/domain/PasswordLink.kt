package io.github.mr3zee.artlibrary.domain

private val BASE64_URL_256_BITS = Regex("[A-Za-z0-9_-]{43}")
private const val LINK_PATH = "/password"

/**
 * A link for a new password, which an administrator makes for a user: `https://b.example/password#code=<code>`. The browser doesn't
 * send the part after the `#`, so the code isn't in the logs of a web server or a proxy.
 */
class PasswordLink(val code: String) {
    /** @param publicUrl the address of the web app */
    fun toText(publicUrl: String): String = "${publicUrl.trimEnd('/')}$LINK_PATH#code=$code"

    /** Has no code, because the code is a secret. */
    override fun toString(): String = "PasswordLink"

    companion object {
        /** Trims the text. Ignores the start of the link and unknown parts after the `#`. */
        fun parse(text: String): Validation<PasswordLink> {
            val codes = text.trim().substringAfter('#', "").split('&').filter { it.startsWith("code=") }
            val code = codes.singleOrNull()?.removePrefix("code=")?.takeIf(BASE64_URL_256_BITS::matches)
                ?: return Validation.Invalid(ValidationError.WRONG_FORMAT, "This isn't a complete password link. Copy the link again.")
            return Validation.Valid(PasswordLink(code))
        }
    }
}
