plugins {
    id("artlibrary.service")
    id("artlibrary.docker-tests")
    `java-test-fixtures`
}

application {
    applicationName = "catalog"
    mainClass = "io.github.mr3zee.artlibrary.catalog.MainKt"
}

dependencies {
    implementation(projects.shared.domain)
    implementation(libs.exposed.java.time)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.ktor.client.core)
    implementation(libs.ktor.client.java)
    implementation(libs.opentelemetry.ktor)
    // The decoder registers itself in ImageIO.
    runtimeOnly(libs.twelvemonkeys.imageio.webp)

    testFixturesApi(libs.ktor.client.mock)
    testFixturesImplementation(projects.services.common)

    testImplementation(testFixtures(projects.services.common))
    testImplementation(libs.flyway.core)
    testImplementation(libs.kotlinx.coroutines.test)
}

tasks.processResources {
    val properties = mapOf("version" to version.toString())
    inputs.properties(properties)
    filesMatching("catalog.properties") { expand(properties) }
}
