pluginManagement {
    includeBuild("build-logic")
    repositories {
        gradlePluginPortal()
        mavenCentral()
        maven("https://redirector.kotlinlang.org/maven/kxrpc-grpc") {
            name = "kotlinxRpcGrpc"
            content { includeGroup("org.jetbrains.kotlinx") }
        }
    }
}

plugins {
    id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0"
}

dependencyResolutionManagement {
    repositories {
        mavenCentral()
        maven("https://redirector.kotlinlang.org/maven/kxrpc-grpc") {
            name = "kotlinxRpcGrpc"
            content { includeGroup("org.jetbrains.kotlinx") }
        }
    }
}

enableFeaturePreview("TYPESAFE_PROJECT_ACCESSORS")

rootProject.name = "art-library"

include(
    ":shared:domain",
    ":shared:api",
    ":shared:client",
    ":proto",
    ":services:common",
    ":services:gateway",
    ":services:library",
    ":services:catalog",
    ":services:all-in-one",
)
