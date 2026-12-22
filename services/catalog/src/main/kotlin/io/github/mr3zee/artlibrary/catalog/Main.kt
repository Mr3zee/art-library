package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.common.runService

fun main() = runService("catalog") { telemetry -> startCatalog(CatalogConfig.fromEnvironment(), telemetry) }
