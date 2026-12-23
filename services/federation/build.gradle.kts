plugins {
    id("artlibrary.service")
    id("artlibrary.timing-tests")
    id("artlibrary.docker-tests")
    `java-test-fixtures`
}

application {
    applicationName = "federation"
    mainClass = "io.github.mr3zee.artlibrary.federation.MainKt"
}

val federationContract = configurations.dependencyScope("federationContract")
val federationContractFile = configurations.resolvable("federationContractFile") { extendsFrom(federationContract.get()) }

dependencies {
    federationContract(project(projects.proto.path, "federationContract"))
    implementation(projects.shared.domain)
    implementation(libs.exposed.java.time)

    testFixturesApi(testFixtures(projects.services.common))
    testFixturesApi(projects.services.common)

    testImplementation(testFixtures(projects.services.common))
    testImplementation(projects.services.library)
    testImplementation(libs.flyway.core)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.logback.classic)
    testImplementation(libs.opentelemetry.sdk.testing)
}

// The descriptor of `artlibrary.federation.v1`, for `buf breaking` against the last release.
distributions.main {
    contents {
        from(federationContractFile) { into("contract") }
    }
}

// `build` leaves out the long random walks and the tests that wait for a time limit. CI runs `slowTest` for each commit on `main`.
tasks.test {
    useJUnitPlatform { excludeTags("slow") }
}

tasks.register<Test>("slowTest") {
    description = "Runs the random walks of two services and the tests of the time limits, which take some minutes."
    group = LifecycleBasePlugin.VERIFICATION_GROUP
    testClassesDirs = sourceSets.test.get().output.classesDirs
    classpath = sourceSets.test.get().runtimeClasspath
    useJUnitPlatform { includeTags("slow") }
    // The heap of the default container: 60% of 768 MiB.
    maxHeapSize = "460m"
    mustRunAfter(tasks.test)
}

tasks.named<JavaExec>("run") {
    environment("FEDERATION_DB_PASSWORD", providers.environmentVariable("FEDERATION_DB_PASSWORD").getOrElse("federation"))
}

tasks.processResources {
    val properties = mapOf("version" to version.toString())
    inputs.properties(properties)
    filesMatching("federation.properties") { expand(properties) }
}
