plugins {
    id("artlibrary.service")
}

application {
    applicationName = "library"
    mainClass = "io.github.mr3zee.artlibrary.library.MainKt"
}

dependencies {
    implementation(projects.shared.domain)

    testImplementation(testFixtures(projects.services.common))
}
