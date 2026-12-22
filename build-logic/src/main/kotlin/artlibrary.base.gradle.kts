plugins {
    base
}

group = "io.github.mr3zee.artlibrary"
version = "0.1.0-SNAPSHOT"

// The archive names of `:services:library` and a future `:shared:library` must not collide in one lib directory.
extensions.configure<BasePluginExtension> {
    archivesName = "art-library" + path.replace(':', '-')
}

tasks.withType<AbstractArchiveTask>().configureEach {
    isPreserveFileTimestamps = false
    isReproducibleFileOrder = true
}

tasks.withType<Test>().configureEach {
    useJUnitPlatform()
}
