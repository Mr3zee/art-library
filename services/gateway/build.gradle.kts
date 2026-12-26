plugins {
    id("artlibrary.service")
    id("artlibrary.timing-tests")
}

application {
    applicationName = "gateway"
    mainClass = "io.github.mr3zee.artlibrary.gateway.MainKt"
}

dependencies {
    implementation(projects.shared.domain)
    implementation(projects.shared.api)
    implementation(libs.ktor.server.core)
    implementation(libs.ktor.server.netty)
    implementation(libs.ktor.server.content.negotiation)
    implementation(libs.ktor.server.status.pages)
    implementation(libs.ktor.server.body.limit)
    implementation(libs.ktor.server.compression)
    implementation(libs.ktor.serialization.kotlinx.json)
    implementation(libs.opentelemetry.extension.kotlin)
    implementation(libs.opentelemetry.ktor)

    testImplementation(testFixtures(projects.services.common))
    testImplementation(libs.grpc.netty.shaded)
    testImplementation(libs.ktor.server.test.host)
    testImplementation(projects.shared.client)
    testImplementation(libs.logback.classic)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.opentelemetry.sdk.testing)
}

tasks.processResources {
    val properties = mapOf("version" to version.toString())
    inputs.properties(properties)
    filesMatching("gateway.properties") { expand(properties) }
}
