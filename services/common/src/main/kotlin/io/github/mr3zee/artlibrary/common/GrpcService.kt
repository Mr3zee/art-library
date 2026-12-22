package io.github.mr3zee.artlibrary.common

import io.grpc.health.v1.Health
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.RpcServer
import kotlinx.rpc.grpc.server.GrpcServer
import kotlinx.rpc.registerService
import org.slf4j.LoggerFactory
import java.io.IOException
import kotlin.time.Duration.Companion.seconds

/** @property port the port to listen on, or 0 for a free port */
data class GrpcServiceConfig(val port: Int, val database: DatabaseConfig)

/** A running gRPC service with its database. It also serves `grpc.health.v1.Health`. */
class GrpcService private constructor(
    private val server: GrpcServer,
    private val database: ServiceDatabase,
) : AutoCloseable {
    val port: Int get() = server.port

    override fun close() {
        runBlocking {
            server.shutdown()
            server.awaitTermination(5.seconds)
            server.shutdownNow()
        }
        database.close()
    }

    companion object {
        private val log = LoggerFactory.getLogger(GrpcService::class.java)

        /** @throws StartupException when the database isn't available or the port is in use */
        fun start(
            name: String,
            config: GrpcServiceConfig,
            services: RpcServer.(ServiceDatabase) -> Unit = {},
        ): GrpcService {
            val database = ServiceDatabase.open(name, config.database)
            try {
                val server = GrpcServer(config.port) {
                    services {
                        registerService<Health> { HealthService() }
                        services(database)
                    }
                }
                server.start()
                log.info("The service {} listens for gRPC on port {}", name, server.port)
                return GrpcService(server, database)
            } catch (e: Throwable) {
                database.close()
                if (e !is IOException) throw e
                throw StartupException("Can't listen on port ${config.port}: ${e.cause?.message ?: e.message}", e)
            }
        }
    }
}
