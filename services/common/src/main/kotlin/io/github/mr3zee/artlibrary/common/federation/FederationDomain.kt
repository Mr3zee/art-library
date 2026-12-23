package io.github.mr3zee.artlibrary.common.federation

import com.google.common.net.InternetDomainName

/**
 * The domain of an instance, or the host of an endpoint. A value that exists as an object passed all checks of [parse].
 */
class FederationDomain private constructor(private val text: String) {
    /**
     * The name under a public suffix, for example `example.org` for `a.b.example.org`. One owner can make any number of
     * names under it. The names come from the Public Suffix List in Guava, with its private part. The last label is the suffix
     * when the list doesn't have it. A public suffix is its own registrable domain.
     */
    val registrable: String by lazy {
        val name = InternetDomainName.from(text)
        when {
            name.isUnderPublicSuffix -> name.topPrivateDomain().toString()
            name.hasPublicSuffix() -> text
            else -> text.split('.').takeLast(2).joinToString(".")
        }
    }

    override fun equals(other: Any?) = other is FederationDomain && text == other.text
    override fun hashCode() = text.hashCode()
    override fun toString() = text

    companion object {
        private const val MAX_LENGTH = 253

        // The last label starts with a letter. So an IP address in any notation isn't a domain.
        private val FORMAT = Regex("(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?")

        /**
         * Returns `null` for each text that isn't a DNS name in lowercase ASCII with at least one dot. It never repairs a
         * text, because then the owner of one domain can act as another one.
         */
        fun parse(text: String): FederationDomain? =
            if (text.length <= MAX_LENGTH && FORMAT.matches(text)) FederationDomain(text) else null
    }
}
