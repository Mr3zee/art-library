plugins {
    id("artlibrary.kotlin-multiplatform")
    id("artlibrary.serialization")
}

kotlin {
    sourceSets {
        commonMain.dependencies {
            api(projects.shared.domain)
            api(libs.kotlinx.serialization.json)
        }
    }
}
