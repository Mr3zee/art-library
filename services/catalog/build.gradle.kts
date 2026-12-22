plugins {
    id("artlibrary.service")
}

application {
    applicationName = "catalog"
    mainClass = "io.github.mr3zee.artlibrary.catalog.MainKt"
}

dependencies {
    implementation(projects.shared.domain)

    testImplementation(testFixtures(projects.services.common))
}
