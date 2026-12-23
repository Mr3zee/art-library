plugins {
    id("artlibrary.service")
}

application {
    applicationName = "all-in-one"
    mainClass = "io.github.mr3zee.artlibrary.allinone.MainKt"
}

dependencies {
    implementation(projects.services.catalog)
    implementation(projects.services.library)
    implementation(projects.services.federation)
    implementation(projects.services.gateway)

    testImplementation(testFixtures(projects.services.common))
    testImplementation(testFixtures(projects.services.catalog))
    testImplementation(projects.shared.clientTesting)
    testImplementation(libs.kotlinx.serialization.json)
    testImplementation(libs.opentelemetry.sdk.testing)
}

tasks.named<JavaExec>("run") {
    environment("FEDERATION_DB_PASSWORD", providers.environmentVariable("FEDERATION_DB_PASSWORD").getOrElse("federation"))
}
