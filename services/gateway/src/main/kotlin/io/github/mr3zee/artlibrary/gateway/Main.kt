package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.common.runService

fun main() = runService("gateway") { telemetry -> Gateway.start(GatewayConfig.fromEnvironment(), telemetry) }
