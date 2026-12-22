plugins {
    id("artlibrary.kotlin-multiplatform")
}

// The suites are main code, so that the tests of other modules can use them. Only tests depend on this module.
kotlin {
    sourceSets {
        commonMain.dependencies {
            api(projects.shared.client)
            api(kotlin("test"))
            api(libs.kotlinx.coroutines.test)
        }
        jvmMain.dependencies {
            api(kotlin("test-junit5"))
        }
    }
}
