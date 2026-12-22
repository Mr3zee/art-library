plugins {
    id("artlibrary.base")
    kotlin("multiplatform")
}

kotlin {
    jvmToolchain(21)
    compilerOptions {
        allWarningsAsErrors = true
    }

    jvm()
    js {
        browser {
            // The tests run on Node.js, so the build needs no browser.
            testTask { enabled = false }
        }
        nodejs()
    }

    sourceSets {
        commonTest.dependencies {
            implementation(kotlin("test"))
        }
        jvmTest.dependencies {
            runtimeOnly(lib("junit-jupiter"))
            runtimeOnly(lib("junit-platform-launcher"))
        }
    }
}
