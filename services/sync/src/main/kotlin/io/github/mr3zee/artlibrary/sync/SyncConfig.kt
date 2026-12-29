package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.sync.file.FileLimits

/**
 * @property libraryAddress `host:port` of the library service
 * @property limits of a file that a user imports. The service has the complete file in its memory.
 */
data class SyncConfig(val grpc: GrpcServiceConfig, val libraryAddress: String = "$LOOPBACK:8482", val limits: FileLimits = FileLimits()) {
    companion object {
        /** A gRPC message has at most 64 MiB. */
        private val MAX_FILE_MIB = 1..32
        private val MAX_FILE_ROWS = 1..100_000

        /** Goodreads has up to 31 columns, and a smaller limit would refuse its files. */
        private val MAX_FILE_COLUMNS = 50..1_000
        private const val MIB = 1024 * 1024

        fun fromEnvironment(environment: Environment = Environment()): SyncConfig {
            val default = SyncConfig(GrpcServiceConfig.fromEnvironment("sync", defaultPort = 8485, environment))
            return default.copy(
                libraryAddress = environment.string("LIBRARY_ADDRESS", default.libraryAddress),
                limits = FileLimits(
                    maxBytes = limit(environment, "SYNC_MAX_FILE_MIB", MAX_FILE_MIB, default.limits.maxBytes / MIB) * MIB,
                    maxRows = limit(environment, "SYNC_MAX_FILE_ROWS", MAX_FILE_ROWS, default.limits.maxRows),
                    maxColumns = limit(environment, "SYNC_MAX_FILE_COLUMNS", MAX_FILE_COLUMNS, default.limits.maxColumns),
                ),
            )
        }

        private fun limit(environment: Environment, name: String, range: IntRange, default: Int): Int {
            val text = environment.optional(name) ?: return default
            return text.trim().toIntOrNull()?.takeIf { it in range }
                ?: throw StartupException("$name must be a number from ${range.first} to ${range.last}, but it is \"$text\".")
        }
    }
}
