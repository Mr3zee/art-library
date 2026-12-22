plugins {
    id("artlibrary.kotlin-multiplatform")
    id("artlibrary.serialization")
}

kotlin {
    sourceSets {
        commonMain.dependencies {
            api(libs.kotlinx.serialization.json)
        }
    }
}
