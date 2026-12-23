package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.runService
import kotlin.system.exitProcess

fun main(args: Array<String>) {
    if (args.isNotEmpty()) exitProcess(runKeyCommand(args.toList()))
    runService("federation") { telemetry -> startFederation(FederationConfig.fromEnvironment(), telemetry) }
}
