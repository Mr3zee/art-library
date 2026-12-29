package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.common.runService

fun main() = runService("sync") { telemetry -> startSync(SyncConfig.fromEnvironment(), telemetry) }
