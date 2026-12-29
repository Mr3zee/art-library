// The core of the imports. It has no server yet: `docs/import-sync.md` says what the service gets.
plugins {
    id("artlibrary.kotlin-jvm")
}

dependencies {
    implementation(projects.shared.domain)
    implementation(libs.kotlinx.coroutines.core)
}
