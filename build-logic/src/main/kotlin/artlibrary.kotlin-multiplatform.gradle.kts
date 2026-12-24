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
        nodejs {
            // Mocha's limit of 2 seconds for one test is too short on a busy machine: tests that pass alone in 0.7 seconds failed there.
            testTask { useMocha { timeout = "20s" } }
        }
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
