pluginManagement {
    includeBuild("../build-settings")
}

plugins {
    id("artlibrary.repositories")
}

dependencyResolutionManagement {
    // Gradle plugins such as `kotlin-dsl` have dependencies in the plugin portal.
    repositories {
        gradlePluginPortal()
    }
    versionCatalogs {
        create("libs") {
            from(files("../gradle/libs.versions.toml"))
        }
    }
}

rootProject.name = "build-logic"
