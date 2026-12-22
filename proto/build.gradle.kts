import kotlinx.rpc.protoc.ProtocPlugin

plugins {
    id("artlibrary.kotlin-jvm")
    id("artlibrary.grpc")
}

dependencies {
    api(libs.bundles.grpc.api)
}

// A code generator sends the generated code to buf on its standard output, and by default the JVM writes its own
// warnings there too. One warning breaks the build with "cannot parse invalid wire-format data". JVMs that start at
// the same time print such a warning when they lock the same file for performance data. This is the most likely
// cause of one failed CI run (D-001).
val generatorJvmFlags = listOf("-XX:-UsePerfData", "-Xlog:disable", "-Xlog:all=warning:stderr", "-Xmx256m")

rpc {
    protoc {
        plugins.configureEach {
            val default = artifact.get() as ProtocPlugin.Artifact.Local
            local {
                // The command is `java -jar <file>`.
                executor(default.executor.map { it.take(1) + generatorJvmFlags + it.drop(1) })
                executableFiles = default.executableFiles
            }
        }
    }
}
