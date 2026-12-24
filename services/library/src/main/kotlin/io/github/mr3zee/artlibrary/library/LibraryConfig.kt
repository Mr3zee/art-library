package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.library.account.AttemptLimits
import io.github.mr3zee.artlibrary.library.account.RegistrationMode

/**
 * @property instanceName the name on the sign-in screen
 * @property maxCrateItems the maximum number of books in the crate of one account. It only stops a wrong client: the app knows the size of the
 *   books and refuses a book much earlier.
 * @property attemptLimits the limits for sign-in and for changes of a password. Each of the two has its own count. The
 *   limits have no environment variable.
 */
data class LibraryConfig(
    val grpc: GrpcServiceConfig,
    val instanceName: String = "Art Library",
    val registrationMode: RegistrationMode = RegistrationMode.INVITE,
    val attemptLimits: AttemptLimits = AttemptLimits(),
    val registrationLimits: AttemptLimits = AttemptLimits.REGISTRATION,
    val passwordLinkLimits: AttemptLimits = AttemptLimits.PASSWORD_LINK,
    val maxCrateItems: Int = LibraryLimits.MAX_CRATE_ITEMS,
) {
    companion object {
        /** The crate in the room has space for at most 24 books, with the thinnest ones. So a smaller limit refuses books that fit. */
        private val MAX_CRATE_ITEMS = 24..1_000

        fun fromEnvironment(environment: Environment = Environment()): LibraryConfig {
            val default = LibraryConfig(GrpcServiceConfig.fromEnvironment("library", defaultPort = 8482, environment))
            return default.copy(
                instanceName = environment.string("INSTANCE_NAME", default.instanceName),
                registrationMode = environment.optional("REGISTRATION_MODE")?.let(::parseMode)
                    ?: default.registrationMode,
                maxCrateItems = environment.optional("CRATE_MAX_BOOKS")?.let(::parseMaxCrateItems) ?: default.maxCrateItems,
            )
        }

        private fun parseMaxCrateItems(text: String): Int = text.toIntOrNull()?.takeIf { it in MAX_CRATE_ITEMS }
            ?: throw StartupException("CRATE_MAX_BOOKS must be a number from ${MAX_CRATE_ITEMS.first} to ${MAX_CRATE_ITEMS.last}, but it is \"$text\".")

        private fun parseMode(text: String): RegistrationMode =
            RegistrationMode.entries.find { it.name.equals(text, ignoreCase = true) }
                ?: throw StartupException("REGISTRATION_MODE must be open, invite, or closed, but it is \"$text\".")
    }
}
