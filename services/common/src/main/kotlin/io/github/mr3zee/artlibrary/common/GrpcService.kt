package io.github.mr3zee.artlibrary.common

import io.grpc.health.v1.Health
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.RpcServer
import kotlinx.rpc.grpc.server.GrpcServer
import kotlinx.rpc.registerService
import org.slf4j.LoggerFactory
import java.io.IOException
import kotlin.time.Duration.Companion.seconds

/**
 * The part of the configuration that all gRPC services have.
 *
 * @property host the address to listen on: `127.0.0.1` for this computer only, `0.0.0.0` for all networks
 * @property port the port to listen on, or 0 for a free port
 */
data class GrpcServiceConfig(val host: String, val port: Int, val database: DatabaseConfig) {
    companion object {
        /** Reads `<SERVICE>_GRPC_HOST`, `<SERVICE>_GRPC_PORT`, and the variables of [DatabaseConfig]. */
        fun fromEnvironment(service: String, defaultPort: Int, environment: Environment): GrpcServiceConfig {
            val prefix = "${service.uppercase()}_GRPC"
            return GrpcServiceConfig(
                host = environment.string("${prefix}_HOST", LOOPBACK),
                port = environment.port("${prefix}_PORT", defaultPort),
                database = DatabaseConfig.fromEnvironment(service, environment),
            )
        }
    }
}

const val LOOPBACK = "127.0.0.1"

/** A running gRPC service with its database. It also serves `grpc.health.v1.Health`. */
class GrpcService private constructor(
    private val server: GrpcServer,
    private val database: ServiceDatabase,
) : AutoCloseable {
    val port: Int get() = server.port

    override fun close() {
        closeAll(listOf(database, AutoCloseable { stopServer() }))
    }

    private fun stopServer() = runBlocking {
        server.shutdown()
        server.awaitTermination(5.seconds)
        server.shutdownNow()
    }

    companion object {
        private val log = LoggerFactory.getLogger(GrpcService::class.java)

        /** @throws StartupException when the database isn't available or the port is in use */
        fun start(
            name: String,
            config: GrpcServiceConfig,
            telemetry: OpenTelemetry,
            services: RpcServer.(ServiceDatabase) -> Unit,
        ): GrpcService {
            val database = ServiceDatabase.open(name, config.database)
            try {
                val server = grpcServer(config.host, config.port, telemetry) {
                    intercept(GrpcErrorInterceptor)
                    services {
                        registerService<Health> { HealthService(isReady = database::isAvailable) }
                        services(database)
                    }
                }
                server.start()
                log.info("The service {} listens for gRPC on {}:{}", name, config.host, server.port)
                return GrpcService(server, database)
            } catch (e: Throwable) {
                database.close()
                if (e !is IOException) throw e
                throw StartupException(
                    "Can't listen on ${config.host}:${config.port}: ${e.cause?.message ?: e.message}",
                    e,
                )
            }
        }
    }
}
