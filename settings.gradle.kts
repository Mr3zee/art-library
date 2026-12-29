pluginManagement {
    includeBuild("build-settings")
    includeBuild("build-logic")
}

plugins {
    id("artlibrary.repositories")
    id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0"
}

enableFeaturePreview("TYPESAFE_PROJECT_ACCESSORS")

rootProject.name = "art-library"

include(
    ":shared:domain",
    ":shared:api",
    ":shared:client",
    ":shared:client-testing",
    ":proto",
    ":services:common",
    ":services:gateway",
    ":services:library",
    ":services:catalog",
    ":services:federation",
    ":services:sync",
    ":services:all-in-one",
)
