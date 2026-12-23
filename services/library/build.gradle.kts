plugins {
    id("artlibrary.service")
    id("artlibrary.timing-tests")
    id("artlibrary.docker-tests")
}

application {
    applicationName = "library"
    mainClass = "io.github.mr3zee.artlibrary.library.MainKt"
}

dependencies {
    implementation(projects.shared.domain)
    implementation(libs.exposed.java.time)
    implementation(libs.bouncycastle.provider)

    testImplementation(testFixtures(projects.services.common))
    testImplementation(libs.flyway.core)
}
