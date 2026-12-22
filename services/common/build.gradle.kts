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
    implementation(libs.opentelemetry.autoconfigure)
    implementation(libs.opentelemetry.exporter.otlp)
    implementation(libs.opentelemetry.grpc)
    implementation(libs.opentelemetry.logback.appender)
    runtimeOnly(libs.opentelemetry.logback.mdc)
    runtimeOnly(libs.postgresql)
    implementation(libs.logback.classic)

    testFixturesApi(libs.testcontainers.postgresql)

    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.opentelemetry.logback.mdc)
}
