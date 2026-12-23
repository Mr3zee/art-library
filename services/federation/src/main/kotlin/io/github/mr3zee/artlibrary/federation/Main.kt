package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.runService
import kotlin.system.exitProcess

fun main(args: Array<String>) {
    if (args.isNotEmpty()) exitProcess(runKeyCommand(args.toList()))
    runService("federation") { telemetry ->
        // The restart rule of the container starts it again, and then it waits for the database. The shutdown hook closes the ports.
        startFederation(FederationConfig.fromEnvironment(), telemetry, onLostDatabase = { exitProcess(1) })
    }
}
