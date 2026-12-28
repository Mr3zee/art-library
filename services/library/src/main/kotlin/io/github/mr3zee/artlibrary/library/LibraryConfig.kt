package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.account.AttemptLimits
import io.github.mr3zee.artlibrary.library.account.RegistrationMode

/**
 * @property instanceName the name on the sign-in screen
 * @property firstRegistrationMode only for the first start. After that, the database has the mode, and an administrator changes it.
 * @property maxCrateItems the maximum number of books in the crate of one account. It only stops a wrong client: the app knows the size of the
 *   books and refuses a book much earlier.
 * @property maxCrossedOutLines the maximum number of crossed-out lines on the library card and the private note of one book
 * @property maxDeliveryLines the maximum number of lines in the waiting deliveries of one wing. It only stops a wrong client, and it has no environment
 *   variable.
 * @property instanceWings the wings that an account can open. The other services ask this service, so no other one has a setting for it. For everybody
 *   outside, another wing doesn't exist. The books are always one of them. The games aren't in the default, because their room isn't built.
 * @property attemptLimits the limits for sign-in and for changes of a password. Each of the two has its own count. The
 *   limits have no environment variable.
 */
data class LibraryConfig(
    val grpc: GrpcServiceConfig,
    val instanceName: String = "Art Library",
    val firstRegistrationMode: RegistrationMode = RegistrationMode.INVITE,
    val attemptLimits: AttemptLimits = AttemptLimits(),
    val registrationLimits: AttemptLimits = AttemptLimits.REGISTRATION,
    val passwordLinkLimits: AttemptLimits = AttemptLimits.PASSWORD_LINK,
    val maxCrateItems: Int = LibraryLimits.MAX_CRATE_ITEMS,
    val maxCrossedOutLines: Int = LibraryLimits.MAX_CROSSED_OUT_LINES,
    val maxDeliveryLines: Int = LibraryLimits.MAX_DELIVERY_LINES,
    val instanceWings: Set<Wing> = setOf(Wing.BOOKS, Wing.VIDEO),
) {
    companion object {
        /** The crate in the room has space for at most 24 books, with the thinnest ones. So a smaller limit refuses books that fit. */
        private val MAX_CRATE_ITEMS = 24..1_000
        private val MAX_CROSSED_OUT_LINES = 1..1_000

        fun fromEnvironment(environment: Environment = Environment()): LibraryConfig {
            val default = LibraryConfig(GrpcServiceConfig.fromEnvironment("library", defaultPort = 8482, environment))
            return default.copy(
                instanceName = environment.string("INSTANCE_NAME", default.instanceName),
                firstRegistrationMode = environment.optional("REGISTRATION_MODE")?.let(::parseMode)
                    ?: default.firstRegistrationMode,
                maxCrateItems = environment.optional("CRATE_MAX_BOOKS")?.let { parseNumber("CRATE_MAX_BOOKS", it, MAX_CRATE_ITEMS) } ?: default.maxCrateItems,
                maxCrossedOutLines = environment.optional("CARD_MAX_CROSSED_OUT_LINES")
                    ?.let { parseNumber("CARD_MAX_CROSSED_OUT_LINES", it, MAX_CROSSED_OUT_LINES) } ?: default.maxCrossedOutLines,
                instanceWings = environment.optional("LIBRARY_OPEN_WINGS")?.let(::parseWings) ?: default.instanceWings,
            )
        }

        private fun parseWings(text: String): Set<Wing> {
            fun wrong(): Nothing = throw StartupException("LIBRARY_OPEN_WINGS must be a list of books, video, and games with books in it, but it is \"$text\".")
            val wings = text.split(',').map { name -> Wing.entries.find { it.name.equals(name.trim(), ignoreCase = true) } ?: wrong() }
            return if (Wing.BOOKS in wings) wings.toSet() else wrong()
        }

        private fun parseNumber(name: String, text: String, range: IntRange): Int = text.toIntOrNull()?.takeIf { it in range }
            ?: throw StartupException("$name must be a number from ${range.first} to ${range.last}, but it is \"$text\".")

        private fun parseMode(text: String): RegistrationMode =
            RegistrationMode.entries.find { it.name.equals(text, ignoreCase = true) }
                ?: throw StartupException("REGISTRATION_MODE must be open, invite, or closed, but it is \"$text\".")
    }
}
