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
    implementation(projects.services.gateway)

    testImplementation(testFixtures(projects.services.common))
    testImplementation(testFixtures(projects.services.catalog))
    testImplementation(projects.shared.client)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.kotlinx.serialization.json)
    testImplementation(libs.opentelemetry.sdk.testing)
}

// The tests that the in-memory gateway passes too.
kotlin.sourceSets.test {
    kotlin.srcDir(rootProject.file("shared/client/src/gatewayTest/kotlin"))
}
