plugins {
    id("artlibrary.kotlin-jvm")
    id("artlibrary.grpc")
    application
}

dependencies {
    implementation(project(":services:common"))
}

// Netty follows each buffer, and `NettyLeaks` fails the test class that loses one. The second name is of the copy of Netty inside gRPC.
tasks.withType<Test>().matching { it.name != "timingTest" }.configureEach {
    systemProperty("io.netty.leakDetection.level", "paranoid")
    systemProperty("io.grpc.netty.shaded.io.netty.leakDetection.level", "paranoid")
}

// The passwords of the development database in `deploy/compose.yaml`. The services have no default password.
tasks.named<JavaExec>("run") {
    for (service in listOf("catalog", "library")) {
        val variable = "${service.uppercase()}_DB_PASSWORD"
        environment(variable, providers.environmentVariable(variable).getOrElse(service))
    }
}
