package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.library.account.AttemptLimits
import io.github.mr3zee.artlibrary.library.account.RegistrationMode

/**
 * @property instanceName the name on the sign-in screen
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
) {
    companion object {
        fun fromEnvironment(environment: Environment = Environment()): LibraryConfig {
            val default = LibraryConfig(GrpcServiceConfig.fromEnvironment("library", defaultPort = 8482, environment))
            return default.copy(
                instanceName = environment.string("INSTANCE_NAME", default.instanceName),
                registrationMode = environment.optional("REGISTRATION_MODE")?.let(::parseMode)
                    ?: default.registrationMode,
            )
        }

        private fun parseMode(text: String): RegistrationMode =
            RegistrationMode.entries.find { it.name.equals(text, ignoreCase = true) }
                ?: throw StartupException("REGISTRATION_MODE must be open, invite, or closed, but it is \"$text\".")
    }
}
