plugins {
    id("artlibrary.service")
}

application {
    applicationName = "federation"
    mainClass = "io.github.mr3zee.artlibrary.federation.MainKt"
}

dependencies {
    implementation(projects.shared.domain)
    implementation(libs.exposed.java.time)

    testImplementation(testFixtures(projects.services.common))
    testImplementation(libs.logback.classic)
    testImplementation(libs.opentelemetry.sdk.testing)
}

tasks.named<JavaExec>("run") {
    environment("FEDERATION_DB_PASSWORD", providers.environmentVariable("FEDERATION_DB_PASSWORD").getOrElse("federation"))
}

tasks.processResources {
    val properties = mapOf("version" to version.toString())
    inputs.properties(properties)
    filesMatching("federation.properties") { expand(properties) }
}
