plugins {
    id("artlibrary.service")
    id("artlibrary.docker-tests")
}

application {
    applicationName = "all-in-one"
    mainClass = "io.github.mr3zee.artlibrary.allinone.MainKt"
}

dependencies {
    implementation(projects.services.catalog)
    implementation(projects.services.library)
    implementation(projects.services.federation)
    implementation(projects.services.sync)
    implementation(projects.services.gateway)

    testImplementation(testFixtures(projects.services.common))
    testImplementation(testFixtures(projects.services.catalog))
    testImplementation(testFixtures(projects.services.federation))
    testImplementation(libs.flyway.core)
    testImplementation(projects.shared.clientTesting)
    testImplementation(libs.kotlinx.serialization.json)
    testImplementation(libs.opentelemetry.sdk.testing)
}

tasks.named<JavaExec>("run") {
    environment("FEDERATION_DB_PASSWORD", providers.environmentVariable("FEDERATION_DB_PASSWORD").getOrElse("federation"))
    environment("SYNC_DB_PASSWORD", providers.environmentVariable("SYNC_DB_PASSWORD").getOrElse("sync"))
}

// Tests of the rules of `federation` with many accounts, requests, or books. `services/federation` has the same tests, and
// `build` runs only the short ones. CI runs `slowTest` for each commit on `main`.
val slowTests = listOf(
    "*.RealFriendsApiTest.inviteOfFullMakerMakesNormalRequest",
    "*.RealFriendsApiTest.senderNeverLearnsWhyNothingHappens",
    "*.TwoInstancesTest.visitsALargeLibrary",
    "*.LargeExportTest.*",
)

tasks.test {
    filter { slowTests.forEach(::excludeTestsMatching) }
    // `SmokeScriptTest` runs the script.
    inputs.file(rootProject.layout.projectDirectory.file("deploy/smoke-test.sh")).withPropertyName("smokeScript").withPathSensitivity(PathSensitivity.RELATIVE)
}

tasks.register<Test>("slowTest") {
    group = "verification"
    description = "Runs the slow tests, which `test` leaves out."
    testClassesDirs = sourceSets.test.get().output.classesDirs
    classpath = sourceSets.test.get().runtimeClasspath
    filter { slowTests.forEach(::includeTestsMatching) }
}
