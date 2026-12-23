import org.jetbrains.kotlin.gradle.targets.js.yarn.YarnPlugin
import org.jetbrains.kotlin.gradle.targets.js.yarn.YarnRootExtension

// Fixed versions of npm packages with known vulnerabilities. Ktor requests `ws`. Mocha, the test runner of the Kotlin
// Gradle plugin, requests the other packages. After a change, run `./gradlew kotlinUpgradeYarnLock`.
//
// Before you change a version, look for its advisories. Use a version that is at least a few days old, when such a version
// has the fix.
val fixedVersions = mapOf(
    "ws" to "8.23.4",
    "serialize-javascript" to "7.1.5",
    "minimatch" to "11.0.13",
    "glob" to "14.0.9",
    "diff" to "8.0.4",
    // Dependencies of `minimatch` and `glob`. Their newest versions are only hours old.
    "@isaacs/nonrecursive-glob-match" to "1.1.0",
    "lru-cache" to "11.6.1",
)

plugins.withType<YarnPlugin> {
    extensions.configure<YarnRootExtension> {
        for ((name, version) in fixedVersions) resolution(name, version)
    }
}
