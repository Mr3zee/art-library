// The core of the imports. It has no server yet: `docs/import-sync.md` says what the service gets.
plugins {
    id("artlibrary.kotlin-jvm")
    id("artlibrary.grpc")
    id("artlibrary.docker-tests")
}

dependencies {
    implementation(projects.services.common)
    implementation(projects.shared.domain)
    implementation(libs.exposed.java.time)

    testImplementation(testFixtures(projects.services.common))
    testImplementation(projects.services.library)
}
