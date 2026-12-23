package io.github.mr3zee.artlibrary.domain

private val BASE32_130_BITS = Regex("[a-z2-7]{26}")
private val LINK_START = Regex("https?://[^/?#]+/invite")

/** The code of an invite, or the ID of an instance key: 26 characters of lowercase base32. */
fun isInviteCode(text: String): Boolean = BASE32_130_BITS.matches(text)

/**
 * An invite link: `https://b.example/invite#to=kim@b.example&key=<key ID>&code=<code>`. "Invite links" in
 * `docs/federation.md` has the rules.
 *
 * The app shows [address] before it sends the request. The link itself proves nothing.
 *
 * @property keyId the key ID of the maker's instance. `null` only when the instance has no domain.
 * @property origin the start of a link without a domain, for example `http://localhost:8480`. Such a link works only on the
 * instance of the maker. When the origin isn't the one of the app, show both before the user sends the request, because
 * another person can have the name on this instance. `null` for a link with a domain.
 */
data class InviteLink(val address: FriendAddress, val code: String, val keyId: String?, val origin: String? = null) {
    /** @param publicUrl the address of the web app. The link has it only when the instance has no domain. */
    fun toText(publicUrl: String): String {
        val origin = address.domain?.let { "https://$it" } ?: publicUrl.trimEnd('/')
        val key = keyId?.let { "&key=$it" }.orEmpty()
        return "$origin/invite#to=$address$key&code=$code"
    }

    /** Has no code, because the code is a secret. */
    override fun toString(): String = "InviteLink(address=$address)"

    companion object {
        /**
         * Trims the text. Ignores unknown parts after the `#`.
         *
         * @param ownDomain the domain of the own address, or `null` when the own instance has none. An instance with a domain
         * never makes a link without one, so such a link is from another instance and can't work here.
         */
        fun parse(text: String, ownDomain: String?): Validation<InviteLink> {
            val trimmed = text.trim()
            val start = trimmed.substringBefore('#')
            val parts = trimmed.substringAfter('#', "").split('&').map { it.substringBefore('=') to it.substringAfter('=', "") }
            // Some messengers encode the `@`.
            val to = parts.valueOf("to")?.replace("%40", "@")
            val address = to?.let(FriendAddress::parse)?.valueOrNull()
            val code = parts.valueOf("code")?.takeIf(::isInviteCode)
            val key = parts.valueOf("key")
            val domain = address?.domain
            val isValid = address != null && code != null && (key == null || isInviteCode(key)) &&
                if (domain == null) LINK_START.matches(start) else start == "https://$domain/invite" && key != null
            if (!isValid) return wrongLink("This isn't a complete invite link. Copy the link again.")
            if (domain == null && ownDomain != null) return wrongLink("This invite link works only in the library that made it.")
            val origin = if (domain == null) start.removeSuffix("/invite") else null
            return Validation.Valid(InviteLink(address, code, key, origin))
        }

        private fun wrongLink(message: String) = Validation.Invalid(ValidationError.WRONG_FORMAT, message)

        /** Returns `null` also when the link has the part two times. */
        private fun List<Pair<String, String>>.valueOf(name: String): String? = filter { it.first == name }.singleOrNull()?.second
    }
}
