plugins {
    id("artlibrary.kotlin-jvm")
    id("artlibrary.grpc")
    id("artlibrary.timing-tests")
    id("artlibrary.docker-tests")
    `java-test-fixtures`
}

dependencies {
    api(projects.proto)
    api(projects.shared.domain)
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
    implementation(libs.postgresql)
    implementation(libs.slf4j.jul)
    implementation(libs.logback.classic)

    constraints {
        implementation(libs.guava) {
            because("grpc-java asks for 33.5.0-android, which has CVE-2026-102554")
        }
    }

    testFixturesApi(libs.testcontainers.postgresql)
    testFixturesImplementation(libs.junit.jupiter)
    testFixturesImplementation(libs.opentelemetry.autoconfigure)
    testFixturesImplementation(libs.logback.classic)
    testFixturesImplementation(libs.grpc.netty.shaded)
    // `NettyLeaks` needs the Netty of the HTTP server, and only the modules with this server have it.
    testFixturesCompileOnly(libs.ktor.server.netty)

    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.bouncycastle.provider)
    testImplementation(libs.opentelemetry.sdk.testing)
}

tasks.test {
    val contract = rootProject.layout.projectDirectory.dir("proto/src/main/proto/artlibrary/federation/v1")
    inputs.dir(contract).withPropertyName("federationContract").withPathSensitivity(PathSensitivity.RELATIVE)
    pathProperty("federation.contract", contract.asFile)

    // `LogStatementsTest` reads the code of all services.
    val services = rootProject.layout.projectDirectory.dir("services")
    inputs.files(fileTree(services) { include("*/src/main/**/*.kt") })
        .withPropertyName("servicesSources").withPathSensitivity(PathSensitivity.RELATIVE)
    pathProperty("services.sources", services.asFile)
}
