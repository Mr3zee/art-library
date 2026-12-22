plugins {
    id("artlibrary.kotlin-jvm")
    id("artlibrary.grpc")
}

dependencies {
    api(libs.bundles.grpc.api)
}

rpc {
    protoc()
}
