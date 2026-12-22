package io.github.mr3zee.artlibrary.common

import io.opentelemetry.api.OpenTelemetry
import org.slf4j.LoggerFactory
import kotlin.system.exitProcess

/** A service can't start and the message tells the operator what to fix. */
class StartupException(message: String, cause: Throwable? = null) : Exception(message, cause)

/** Starts a service, then blocks until the process gets a stop signal. Exits with the code 1 when the start fails. */
fun runService(name: String, start: (OpenTelemetry) -> AutoCloseable) {
    val log = LoggerFactory.getLogger("io.github.mr3zee.artlibrary.$name")
    val telemetry = startTelemetry(name, Environment())
    val service = try {
        start(telemetry)
    } catch (e: Exception) {
        if (e is StartupException) log.error("The service {} can't start: {}", name, e.message)
        else log.error("The service {} can't start", name, e)
        // Exports the log records that are still in the buffer.
        telemetry.close()
        exitProcess(1)
    }
    Runtime.getRuntime().addShutdownHook(Thread { closeAll(listOf(telemetry, service)) })
    Thread.currentThread().join()
}
