package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.common.runService

fun main() = runService("gateway") { Gateway.start() }
