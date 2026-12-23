package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.common.runService
import io.github.mr3zee.artlibrary.federation.runKeyCommand
import kotlin.system.exitProcess

fun main(args: Array<String>) {
    if (args.isNotEmpty()) exitProcess(runKeyCommand(args.toList()))
    runService("all-in-one") { telemetry -> AllInOne.start(AllInOneConfig.fromEnvironment(), telemetry) }
}
