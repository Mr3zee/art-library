plugins {
    id("artlibrary.kotlin-jvm")
    id("artlibrary.grpc")
    `java-test-fixtures`
}

dependencies {
    api(projects.proto)
    api(libs.kotlinx.coroutines.core)
    api(libs.kotlinx.rpc.grpc.client)
    api(libs.kotlinx.rpc.grpc.server)
    api(libs.exposed.jdbc)
    api(platform(libs.opentelemetry.bom))
    api(libs.opentelemetry.api)
    implementation(libs.hikari)
    implementation(libs.bundles.flyway)
    implementation(libs.grpc.netty.shaded)
    implementation(libs.guava)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.opentelemetry.autoconfigure)
    implementation(libs.opentelemetry.exporter.otlp)
    implementation(libs.opentelemetry.grpc)
    implementation(libs.opentelemetry.logback.appender)
    runtimeOnly(libs.opentelemetry.logback.mdc)
    runtimeOnly(libs.postgresql)
    implementation(libs.logback.classic)

    constraints {
        implementation(libs.guava) {
            because("grpc-java asks for 33.5.0-android, which has CVE-2026-102554")
        }
    }

    testFixturesApi(libs.testcontainers.postgresql)

    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.bouncycastle.provider)
    testImplementation(libs.opentelemetry.logback.mdc)
    testImplementation(libs.opentelemetry.sdk.testing)
}

tasks.test {
    useJUnitPlatform { excludeTags("timing") }
    val contract = rootProject.layout.projectDirectory.dir("proto/src/main/proto/artlibrary/federation/v1")
    inputs.dir(contract).withPropertyName("federationContract").withPathSensitivity(PathSensitivity.RELATIVE)
    systemProperty("federation.contract", contract.asFile.path)
}

// A measurement of times. On a busy machine, run it alone: `build -x timingTest`, and then `timingTest`.
val timingTest = tasks.register<Test>("timingTest") {
    description = "Compares the response times of the federation server for known and unknown domains."
    group = LifecycleBasePlugin.VERIFICATION_GROUP
    testClassesDirs = sourceSets.test.get().output.classesDirs
    classpath = sourceSets.test.get().runtimeClasspath
    useJUnitPlatform { includeTags("timing") }
    mustRunAfter(tasks.test)
}

tasks.check {
    dependsOn(timingTest)
}
