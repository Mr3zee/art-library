plugins {
    id("artlibrary.service")
    id("artlibrary.docker-tests")
}

application {
    applicationName = "sync"
    mainClass = "io.github.mr3zee.artlibrary.sync.MainKt"
}

dependencies {
    implementation(projects.shared.domain)
    implementation(libs.exposed.java.time)

    testImplementation(testFixtures(projects.services.common))
    testImplementation(projects.services.library)
}

tasks.named<JavaExec>("run") {
    environment("SYNC_DB_PASSWORD", providers.environmentVariable("SYNC_DB_PASSWORD").getOrElse("sync"))
}
