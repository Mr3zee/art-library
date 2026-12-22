package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.common.runService

fun main() = runService("all-in-one") { telemetry -> AllInOne.start(AllInOneConfig.fromEnvironment(), telemetry) }
