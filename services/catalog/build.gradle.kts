plugins {
    id("artlibrary.service")
}

application {
    applicationName = "catalog"
    mainClass = "io.github.mr3zee.artlibrary.catalog.MainKt"
}

dependencies {
    implementation(projects.shared.domain)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.ktor.client.core)
    implementation(libs.ktor.client.java)
    implementation(libs.opentelemetry.ktor)
    // The decoder registers itself in ImageIO.
    runtimeOnly(libs.twelvemonkeys.imageio.webp)

    testImplementation(testFixtures(projects.services.common))
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.ktor.client.mock)
}

tasks.processResources {
    val properties = mapOf("version" to version.toString())
    inputs.properties(properties)
    filesMatching("catalog.properties") { expand(properties) }
}
