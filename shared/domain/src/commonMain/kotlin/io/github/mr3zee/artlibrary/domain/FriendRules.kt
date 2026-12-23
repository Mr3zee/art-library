package io.github.mr3zee.artlibrary.domain

import kotlin.time.Duration
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

object FriendLimits {
    /** Friends and sent requests of one account together. */
    const val MAX_FRIENDS = 500
    const val MAX_REQUESTS_PER_DAY = 20

    /** Received requests that wait. A request with a valid invite doesn't count. */
    const val MAX_WAITING_REQUESTS = 100
    const val MAX_OPEN_INVITES = 20
    const val MAX_BLOCKS = 1_000
    val REQUEST_LIFETIME: Duration = 30.days
    val INVITE_LIFETIME: Duration = 7.days
}

/**
 * The visit refresh: an open room closes when the app can't confirm the friendship. The app asks after
 * [REFRESH_INTERVAL] and when the window gets the focus.
 */
object VisitRules {
    val REFRESH_INTERVAL: Duration = 5.minutes

    /** The time between the first failure and the second try. */
    val RETRY_DELAY: Duration = 30.seconds

    /** The longest time that a room stays open after the last confirmation, also while a request runs. */
    val MAX_UNCONFIRMED: Duration = 6.minutes

    /** The number of failures in a row that closes the room. */
    const val MAX_FAILURES = 2
}

private const val DOMAIN_MAX_LENGTH = 253
private val DOMAIN_LABEL = Regex("[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?")

/**
 * Checks the domain of an instance: a DNS name in lowercase ASCII with at least one dot. Doesn't repair the text, because
 * two instances must never read one text as two different domains.
 */
fun validateInstanceDomain(text: String): Validation<String> {
    val labels = text.split('.')
    return when {
        text.length > DOMAIN_MAX_LENGTH -> tooLong("The domain", DOMAIN_MAX_LENGTH)
        labels.size < 2 || !labels.all(DOMAIN_LABEL::matches) || labels.last().all { it in '0'..'9' } ->
            Validation.Invalid(
                ValidationError.WRONG_FORMAT,
                "A domain has only lowercase letters from a to z, digits, hyphens, and dots, for example books.example.",
            )

        else -> Validation.Valid(text)
    }
}

/**
 * The address of a user.
 *
 * @property domain `null` for a user of the own instance when the instance has no domain
 */
data class FriendAddress(val userName: String, val domain: String?) {
    /** The complete address, for example `kim@b.example`. */
    override fun toString(): String = if (domain == null) userName else "$userName@$domain"

    companion object {
        /** Reads `kim@b.example`, or `kim` for a user of the own instance. Trims the text and repairs nothing else. */
        fun parse(text: String): Validation<FriendAddress> {
            val trimmed = text.trim()
            val name = when (val result = validateUserName(trimmed.substringBefore('@'))) {
                is Validation.Valid -> result.value
                is Validation.Invalid -> return result
            }
            if ('@' !in trimmed) return Validation.Valid(FriendAddress(name, domain = null))
            return when (val domain = validateInstanceDomain(trimmed.substringAfter('@'))) {
                is Validation.Valid -> Validation.Valid(FriendAddress(name, domain.value))
                is Validation.Invalid -> domain
            }
        }
    }
}

/** An entry in the lists of the administrator: `b.example`, or `*.b.example` for this domain and all names under it. */
data class DomainPattern(val domain: String, val withSubdomains: Boolean) {
    fun matches(other: String): Boolean = other == domain || withSubdomains && other.endsWith(".$domain")

    override fun toString(): String = if (withSubdomains) "*.$domain" else domain

    companion object {
        fun parse(text: String): Validation<DomainPattern> {
            val trimmed = text.trim()
            val domain = trimmed.removePrefix("*.")
            // `*.example` is valid, so the name after the star needs no dot.
            val isTopLevel = domain != trimmed && DOMAIN_LABEL.matches(domain) && !domain.all { it in '0'..'9' }
            if (isTopLevel) return Validation.Valid(DomainPattern(domain, withSubdomains = true))
            return when (val result = validateInstanceDomain(domain)) {
                is Validation.Valid -> Validation.Valid(DomainPattern(domain, withSubdomains = domain != trimmed))
                is Validation.Invalid -> result
            }
        }
    }
}
