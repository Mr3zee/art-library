import org.jetbrains.kotlin.gradle.targets.js.yarn.YarnPlugin
import org.jetbrains.kotlin.gradle.targets.js.yarn.YarnRootExtension

// Fixed versions of npm packages with known vulnerabilities. Ktor requests `ws`. Mocha, the test runner of the Kotlin
// Gradle plugin, requests the other packages. After a change, run `./gradlew kotlinUpgradeYarnLock`.
val fixedVersions = mapOf(
    "ws" to "8.23.4",
    "serialize-javascript" to "7.1.6",
    "minimatch" to "11.0.22",
    "glob" to "13.0.7",
    "diff" to "8.0.4",
)

plugins.withType<YarnPlugin> {
    extensions.configure<YarnRootExtension> {
        for ((name, version) in fixedVersions) resolution(name, version)
    }
}
