// The repositories of the main build and of `build-logic`, for plugins and for dependencies.

fun RepositoryHandler.kotlinxRpcGrpc() {
    maven("https://redirector.kotlinlang.org/maven/kxrpc-grpc") {
        name = "kotlinxRpcGrpc"
        content {
            // The code generators of kotlinx-rpc have the prefix `protoc-gen`.
            includeModuleByRegex("org\\.jetbrains\\.kotlinx", "(kotlinx-rpc|protoc-gen)-.*")
        }
    }
}

pluginManagement.repositories {
    gradlePluginPortal()
    mavenCentral()
    kotlinxRpcGrpc()
}

dependencyResolutionManagement.repositories {
    mavenCentral()
    kotlinxRpcGrpc()
}
