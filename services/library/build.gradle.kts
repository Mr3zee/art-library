plugins {
    id("artlibrary.service")
}

application {
    applicationName = "library"
    mainClass = "io.github.mr3zee.artlibrary.library.MainKt"
}

dependencies {
    testImplementation(testFixtures(projects.services.common))
}
