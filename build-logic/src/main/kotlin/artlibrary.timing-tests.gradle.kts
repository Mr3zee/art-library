// Tests with the tag `timing` wait for real time or measure it. On a busy machine, run them alone:
// `build -x timingTest`, and then `timingTest --max-workers=1`. CI does this in two jobs.
import org.gradle.api.tasks.testing.logging.TestExceptionFormat

plugins {
    id("artlibrary.kotlin-jvm")
}

tasks.test {
    useJUnitPlatform { excludeTags("timing") }
}

val timingTest = tasks.register<Test>("timingTest") {
    description = "Runs the tests that depend on real time, which `test` leaves out."
    group = LifecycleBasePlugin.VERIFICATION_GROUP
    testClassesDirs = sourceSets.test.get().output.classesDirs
    classpath = sourceSets.test.get().runtimeClasspath
    useJUnitPlatform { includeTags("timing") }
    mustRunAfter(tasks.test)
    // The message of a failure has the numbers, and the log of the CI shows it without the report.
    testLogging { exceptionFormat = TestExceptionFormat.FULL }
}

tasks.check {
    dependsOn(timingTest)
}
