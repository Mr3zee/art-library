import kotlinx.rpc.protoc.ProtocPlugin

plugins {
    id("artlibrary.kotlin-jvm")
    id("artlibrary.grpc")
}

dependencies {
    api(libs.bundles.grpc.api)
    testImplementation(projects.shared.domain)
    testImplementation(libs.protobuf.java)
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

val protoSources = layout.projectDirectory.dir("src/main/proto")
val contractDescriptor = layout.buildDirectory.file("contracts/descriptor.binpb")

/** Compiles all contracts into a descriptor for the contract tests. */
val describeContracts = tasks.register<Exec>("describeContracts") {
    val buf: FileCollection = files(configurations.named("bufExecutable"))
    inputs.files(buf).withPropertyName("buf").withNormalizer(ClasspathNormalizer::class)
    inputs.dir(protoSources).withPropertyName("protoSources").withPathSensitivity(PathSensitivity.RELATIVE)
    outputs.file(contractDescriptor)
    val output = contractDescriptor.get().asFile
    val sources = protoSources.asFile
    workingDir = sources
    doFirst {
        val file = buf.singleFile
        file.setExecutable(true)
        commandLine(file.path, "build", sources.path, "-o", output.path)
    }
}

val federationDescriptor = layout.buildDirectory.file("federation/descriptor.binpb")

/** Compiles only the contract between instances into a descriptor for the image of `federation`. */
val describeFederationContract = tasks.register<Exec>("describeFederationContract") {
    val buf: FileCollection = files(configurations.named("bufExecutable"))
    inputs.files(buf).withPropertyName("buf").withNormalizer(ClasspathNormalizer::class)
    inputs.dir(protoSources).withPropertyName("protoSources").withPathSensitivity(PathSensitivity.RELATIVE)
    outputs.file(federationDescriptor)
    val output = federationDescriptor.get().asFile
    val sources = protoSources.asFile
    workingDir = sources
    doFirst {
        val file = buf.singleFile
        file.setExecutable(true)
        commandLine(file.path, "build", sources.path, "--path", "$sources/artlibrary/federation", "-o", output.path)
    }
}

// The image of `federation` has the descriptor. So a release has it, and the next one can compare its contract with it.
val federationContract = configurations.consumable("federationContract")
artifacts.add(federationContract.name, describeFederationContract.map { federationDescriptor.get() })

tasks.test {
    inputs.file(describeContracts.map { contractDescriptor.get() }).withPropertyName("contractDescriptor")
        .withPathSensitivity(PathSensitivity.NONE)
    inputs.dir(protoSources.dir("artlibrary/federation")).withPropertyName("federationSources")
        .withPathSensitivity(PathSensitivity.RELATIVE)
    pathProperty("contract.descriptor", contractDescriptor.get().asFile)
    pathProperty("federation.sources", protoSources.dir("artlibrary/federation/v1").asFile)
}
