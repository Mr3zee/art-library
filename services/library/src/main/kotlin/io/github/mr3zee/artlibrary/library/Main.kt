package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.runService

fun main() = runService("library") { telemetry -> startLibrary(LibraryConfig.fromEnvironment(), telemetry) }
