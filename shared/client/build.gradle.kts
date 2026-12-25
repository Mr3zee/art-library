plugins {
    id("artlibrary.kotlin-multiplatform")
}

val messages = rootProject.layout.projectDirectory.dir("shared/messages")

val clientMessages by tasks.registering(GenerateClientMessages::class) {
    description = "Makes the Kotlin functions for the messages of the view models."
    catalog = messages.file("en-US.json")
    sources = layout.buildDirectory.dir("generated/messages")
}

kotlin {
    js {
        outputModuleName = "art-library-client"
        useEsModules()
        binaries.library()
        generateTypeScriptDefinitions()
        compilerOptions {
            target = "es2015"
        }
    }

    sourceSets {
        commonMain {
            kotlin.srcDir(clientMessages)
        }
        commonMain.dependencies {
            api(projects.shared.domain)
            api(projects.shared.api)
            api(libs.ktor.client.core)
            implementation(libs.ktor.client.content.negotiation)
            implementation(libs.ktor.serialization.kotlinx.json)
        }
        commonTest.dependencies {
            implementation(projects.shared.clientTesting)
            implementation(libs.kotlinx.coroutines.test)
            implementation(libs.ktor.client.mock)
        }
        jvmMain.dependencies {
            implementation(libs.ktor.client.cio)
        }
        jsMain.dependencies {
            implementation(libs.ktor.client.js)
        }
    }
}

tasks.named<Test>("jvmTest") {
    // `TextRulesTest` reads the sources, and `ItemWordsTest` the texts of the catalog.
    val sources = files("src", "../domain/src", messages.file("kotlin-sentences.txt"), messages.file("en-US.json"))
    inputs.files(sources).withPropertyName("textRules").withPathSensitivity(PathSensitivity.RELATIVE)
    pathProperty("shared.directory", file(".."))
}

tasks.named("check") {
    dependsOn(gradle.includedBuild("build-logic").task(":test"))
}
