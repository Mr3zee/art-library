plugins {
    id("artlibrary.kotlin-jvm")
    id("artlibrary.grpc")
    application
}

dependencies {
    implementation(project(":services:common"))
}
