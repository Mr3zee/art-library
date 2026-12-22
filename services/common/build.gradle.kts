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
    api(libs.hikari)
    implementation(libs.bundles.flyway)
    runtimeOnly(libs.postgresql)
    runtimeOnly(libs.grpc.netty.shaded)
    runtimeOnly(libs.logback.classic)

    testFixturesApi(libs.testcontainers.postgresql)
}
