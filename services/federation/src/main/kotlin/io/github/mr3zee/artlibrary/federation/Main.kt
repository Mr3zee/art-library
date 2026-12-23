package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.runService

fun main() = runService("federation") { telemetry -> startFederation(FederationConfig.fromEnvironment(), telemetry) }
