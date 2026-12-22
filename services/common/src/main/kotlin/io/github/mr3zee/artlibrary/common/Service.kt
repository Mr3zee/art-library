package io.github.mr3zee.artlibrary.common

import org.slf4j.LoggerFactory
import kotlin.system.exitProcess

/** A service can't start and the message tells the operator what to fix. */
class StartupException(message: String, cause: Throwable? = null) : Exception(message, cause)

/** Starts a service, then blocks until the process gets a stop signal. Exits with the code 1 when the start fails. */
fun runService(name: String, start: () -> AutoCloseable) {
    val log = LoggerFactory.getLogger("io.github.mr3zee.artlibrary.$name")
    val service = try {
        start()
    } catch (e: StartupException) {
        log.error("The service {} can't start: {}", name, e.message)
        exitProcess(1)
    } catch (e: Exception) {
        log.error("The service {} can't start", name, e)
        exitProcess(1)
    }
    Runtime.getRuntime().addShutdownHook(Thread { service.close() })
    Thread.currentThread().join()
}
