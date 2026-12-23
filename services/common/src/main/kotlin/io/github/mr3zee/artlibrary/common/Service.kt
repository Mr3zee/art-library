package io.github.mr3zee.artlibrary.common

import io.opentelemetry.api.OpenTelemetry
import org.slf4j.LoggerFactory
import kotlin.system.exitProcess

/** A service can't start and the message tells the operator what to fix. */
open class StartupException(message: String, cause: Throwable? = null) : Exception(message, cause), SafeMessage

/** Starts a service, then blocks until the process gets a stop signal. Exits with the code 1 when the start fails. */
fun runService(name: String, start: (OpenTelemetry) -> AutoCloseable) {
    val log = LoggerFactory.getLogger("io.github.mr3zee.artlibrary.$name")
    val started = mutableListOf<AutoCloseable>()
    try {
        val telemetry = startTelemetry(name, Environment()).also { started += it }
        started += AutoCloseable { ServiceLog.writeSummaries(all = true) }
        started += start(telemetry)
    } catch (e: Exception) {
        if (e is StartupException) log.error("The service {} can't start: {}", name, e.message)
        else log.error("The service {} can't start", name, e)
        try {
            // Exports the log records that are still in the buffer.
            closeAll(started)
        } finally {
            exitProcess(1)
        }
    }
    Runtime.getRuntime().addShutdownHook(Thread { closeAll(started) })
    Thread.currentThread().join()
}
